"""Run-campaign hand-off to the Email Sequencing module: what ps_banks sends."""
from app.services import campaigns


def test_rows_fill_first_name_so_greetings_are_not_blank():
    df = campaigns.resolve_audience({"risk_levels": ["critical"], "branch": "Pune FC Road"})
    rows = campaigns.build_rows(df.head(3), "critical risk · Pune FC Road")
    first = df.iloc[0]
    assert rows[0]["First Name"] == rows[0]["Last Name"] == first["Surname"]
    assert rows[0]["Branch"] == "Pune FC Road" and rows[0]["Email"]


def test_mappings_mark_name_and_email_as_system_fields():
    by_field = {m["system_field"]: m for m in campaigns.build_mappings()}
    for field in ("email", "first_name", "last_name"):
        assert by_field[field]["is_system"] is True
    assert by_field["branch"] == {"csv_column": "Branch", "system_field": "branch", "merge_tag": "{{branch}}", "is_system": False}


def test_preview_counts_the_same_audience_the_page_shows():
    res = campaigns.preview({"risk_levels": ["critical"], "branch": "Pune FC Road"})
    assert res["count"] == len(campaigns.resolve_audience({"risk_levels": ["critical"], "branch": "Pune FC Road"}))
    assert res["label"] == "critical risk · Pune FC Road"
