from typing import List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from ..services import campaigns
from ..services.campaigns import CampaignError

router = APIRouter(prefix="/campaigns", tags=["campaigns"])


class AudienceSpec(BaseModel):
    """A group of customers, exactly as the UI filters them. All fields are
    optional and combined with AND; an empty spec means every customer."""

    model_config = ConfigDict(populate_by_name=True)

    rfm_segment: Optional[str] = Field(default=None, alias="rfmSegment", description="Segments page: At-Risk, Champions, ...")
    risk_levels: Optional[List[str]] = Field(default=None, alias="riskLevels", description="critical / high / medium / low")
    wealth_segment: Optional[str] = Field(default=None, alias="wealthSegment", description="retail / mass_affluent / hni")
    branch: Optional[str] = None
    q: Optional[str] = Field(default=None, max_length=100, description="Pulse-page search text")
    label: Optional[str] = Field(default=None, max_length=120, description="Display name for the group")

    def as_dict(self) -> dict:
        return self.model_dump()


def _run(fn, spec: AudienceSpec):
    try:
        return fn(spec.as_dict())
    except CampaignError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))


@router.get("/status")
def status():
    """Whether the Email Sequencing module is reachable, and where it lives."""
    return campaigns.seq_status()


@router.post("/preview")
def preview(spec: AudienceSpec):
    """Size and a sample of the group, plus whether addresses are real or placeholders."""
    return _run(campaigns.preview, spec)


@router.post("/launch")
def launch(spec: AudienceSpec):
    """Send the group to the Email Sequencing module as an Import List and
    return `redirectUrl` - the page in that module the browser should open."""
    return _run(campaigns.launch, spec)
