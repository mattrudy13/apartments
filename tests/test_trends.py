from build import apply_specials, complex_trends, prepare_history, same_plan_change

DATES = ["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"]
CRITERIA = {"beds": [1.0, 2.0], "max_monthly": 1900, "min_lease_months": None}


def pull(plans, specials=()):
    """plans: [(code, name, beds, [unit prices])]"""
    return {
        "name": "Test", "url": "x", "property": {"address": None},
        "floorplans": [{"code": code, "name": name, "beds": beds, "rent_min": min([p for p in prices if p], default=None),
                        "units_available": len(prices), "earliest_available": None, "lease_months": 12,
                        "specials": list(specials)} for code, name, beds, prices in plans],
        "units": [{"unit_number": f"{code}-{i}", "building": None, "floorplan_code": code, "price": p,
                   "available_date": None, "lease_months": 12, "specials": []}
                  for code, _, _, prices in plans for i, p in enumerate(prices)],
    }


def trends(*pulls, stale=False, **cfg):
    cfg = {"slug": "t", "name": "Test", "url": "x", **cfg}
    history = []
    for d, s in zip(DATES, pulls):
        apply_specials(s, d)
        history.append((d, s))
    return complex_trends(cfg, prepare_history(cfg, history, CRITERIA), stale)


# ---------- same_plan_change ----------

def test_cheap_plan_leaving_or_arriving_is_not_a_price_change():
    assert same_plan_change([{"A": 1500, "B": 2500}, {"B": 2500}]) == [0.0, 0.0]
    assert same_plan_change([{"B": 2500}, {"A": 1500, "B": 2500}]) == [0.0, 0.0]


def test_plans_count_equally():
    assert same_plan_change([{"A": 1000, "B": 3000}, {"A": 1100, "B": 3000}]) == [0.0, 4.9]


def test_returning_plan_is_not_counted_twice():
    # B rose the same 10% as A, but wasn't listed for the pull where A did.
    assert same_plan_change([{"A": 1000, "B": 2000}, {"A": 1100}, {"A": 1100, "B": 2200}]) == [0.0, 10.0, 10.0]


def test_plan_repriced_while_unlisted_counts_when_it_returns():
    assert same_plan_change([{"A": 1000}, {}, {"A": 1200}]) == [0.0, None, 20.0]


# ---------- complex_trends ----------

def test_cheapest_unit_per_plan_matched_by_name_across_ids():
    t = trends(pull([("1", "A1", 1, [1600, 1500])]), pull([("9", "A1", 1, [1650])]))
    bed = t["beds"]["1"]
    assert t["dates"] == DATES[:2] and t["fees_known"] is False
    assert bed["plans"] == [{"name": "A1", "net": [1500, 1650], "listed": [1500, 1650]}]
    assert bed["change"] == {"net": 10.0, "listed": 10.0} and bed["since"] == DATES[0]


def test_after_specials_and_listed_differ():
    free = [{"title": "1 Month Free", "description": ""}]
    bed = trends(pull([("1", "A1", 1, [1200])], free), pull([("1", "A1", 1, [1200])]))["beds"]["1"]
    assert bed["plans"][0]["net"] == [1100, 1200] and bed["plans"][0]["listed"] == [1200, 1200]
    assert bed["change"] == {"net": 9.1, "listed": 0.0}


def test_listed_price_includes_fees_where_the_site_lists_them():
    s = pull([("1", "A1", 1, [1500])])
    s["units"][0]["total_price"] = 1635
    t = trends(s)
    assert t["fees_known"] is True
    assert t["beds"]["1"]["plans"][0] == {"name": "A1", "net": [1635], "listed": [1635]}


def test_same_name_in_two_sizes_stays_separate_and_other_sizes_are_left_out():
    t = trends(pull([("1", "Bay", 1, [1500]), ("2", "Bay", 2, [2000]), ("0", "S", 0, [1200]), ("3", "C", 3, [3000])]))
    assert set(t["beds"]) == {"1", "2"}
    assert t["beds"]["2"]["plans"][0]["net"] == [2000]


def test_starts_at_unit_history_since():
    t = trends(pull([("1", "A1", 1, [1000])]), pull([("1", "A1", 1, [1500])]), unit_history_since=DATES[1])
    assert t["dates"] == [DATES[1]] and t["beds"]["1"]["change"]["net"] == 0.0


def test_rough_when_few_plans_are_listed():
    abc = [("1", "A", 1, [1500]), ("2", "B", 1, [1600]), ("3", "C", 1, [1700]), ("4", "D", 1, [1800]), ("5", "E", 1, [1900])]
    bed = lambda n: trends(pull(abc), pull(abc[:n]))["beds"]["1"]
    assert (bed(3)["listed_now"], bed(3)["rough"]) == (3, False)
    assert (bed(2)["listed_now"], bed(2)["rough"]) == (2, True)      # under half
    assert trends(pull(abc[:1]))["beds"]["1"]["rough"] is True       # a single plan


def test_size_with_nothing_listed_now_keeps_its_last_change():
    bed = trends(pull([("1", "A", 1, [1000])]), pull([("1", "A", 1, [1100])]), pull([("1", "A", 1, [])]))["beds"]["1"]
    assert bed["listed_now"] == 0 and bed["rough"] is True
    assert bed["change"]["net"] == 10.0 and bed["plans"][0]["net"] == [1000, 1100, None]


def test_unpriced_or_missing_data_is_left_out():
    first_priced_later = trends(pull([("1", "A", 1, [None])]), pull([("1", "A", 1, [1500])]))["beds"]["1"]
    assert first_priced_later["since"] == DATES[1]
    assert trends(pull([("1", "A", 1, [None])]))["beds"] == {}
    empty = trends()
    assert empty["dates"] == [] and empty["beds"] == {}


def test_stale_complex_keeps_its_last_data():
    t = trends(pull([("1", "A", 1, [1500])]), stale=True)
    assert t["stale"] is True and t["beds"]["1"]["plans"][0]["net"] == [1500]
