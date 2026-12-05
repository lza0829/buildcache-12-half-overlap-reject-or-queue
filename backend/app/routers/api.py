from __future__ import annotations
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from app.services import build as S

router = APIRouter()


class ChangeIn(BaseModel):
    工程ID: int = 1
    路径: str
    摘要: str


class HitIn(BaseModel):
    工程ID: int = 1
    键摘要: str
    强制未命中: bool = False


class InvalidateIn(BaseModel):
    工程ID: int = 1
    条目ID: int | None = None
    键摘要: str | None = None


class PolicyIn(BaseModel):
    上限条数: int | None = None
    TTL分钟: int | None = None
    自动作废: str | None = None
    冻结: str | None = None
    并行未命合流听法: str | None = None
    parallel_miss_mode: str | None = None


class DoubleSendIn(BaseModel):
    工程ID: int = 1
    键摘要: str = "twin-miss-key"
    清场: bool = False


class ControlBagIn(BaseModel):
    工程ID: int = 1
    键列表: list[str] = ["other-miss-a", "other-miss-b"]


class HalfStartIn(BaseModel):
    工程ID: int = 1
    目标键: str


class HalfFinishIn(BaseModel):
    半编ID: int
    成功: bool = True


class VerifyIn(BaseModel):
    工程ID: int = 1
    投影: str


class FpIn(BaseModel):
    工程ID: int = 1
    指纹: str


@router.get("/总览")
def overview(工程ID: int = 1):
    return S.overview(工程ID)


@router.get("/工程册")
def projects():
    return {"列表": S.list_projects()}


@router.get("/模块")
def modules(工程ID: int = 1):
    return {"列表": S.list_modules(工程ID)}


@router.get("/变更加")
def changes(工程ID: int = 1):
    return {"列表": S.list_changes(工程ID)}


@router.post("/变更加")
def add_change(body: ChangeIn):
    return S.add_change(body.工程ID, body.路径, body.摘要)


@router.get("/编译队")
def jobs(工程ID: int = 1):
    return {"列表": S.list_jobs(工程ID)}


@router.get("/缓存格")
def cache(工程ID: int = 1):
    return {"列表": S.list_cache(工程ID)}


@router.get("/产物纹")
def arts(工程ID: int = 1):
    return {"列表": S.list_artifacts(工程ID)}


@router.get("/策钉页")
def policy_get():
    return S.get_policy()


@router.post("/策钉页")
def policy_set(body: PolicyIn):
    return S.set_policy(
        max_entries=body.上限条数,
        ttl_min=body.TTL分钟,
        auto_invalidate=body.自动作废,
        freeze=body.冻结,
        parallel_miss_mode=body.并行未命合流听法 or body.parallel_miss_mode,
    )  # keys map inside service


@router.get("/编译队/进行中")
def jobs_active(工程ID: int = 1, 键摘要: str | None = None):
    return S.list_active_jobs(工程ID, 键摘要)


@router.get("/并行未命/态")
def parallel_state(工程ID: int = 1, 键摘要: str = "twin-miss-key", 回合ID: str | None = None):
    return S.parallel_state(工程ID, 键摘要, 回合ID)


@router.post("/双发未命")
def double_send(body: DoubleSendIn):
    return S.double_send(body.工程ID, body.键摘要, clear_first=body.清场)


@router.post("/并行未命双发")
def double_send_alias(body: DoubleSendIn):
    """同构别名：便于夹具/核验按不同命名发现这枚一键双发。"""
    return S.double_send(body.工程ID, body.键摘要, clear_first=body.清场)


@router.post("/对照袋")
def control_bag(body: ControlBagIn):
    return S.control_bag(body.工程ID, body.键列表)


@router.post("/对照双发")
def control_bag_alias(body: ControlBagIn):
    return S.control_bag(body.工程ID, body.键列表)


@router.post("/命中判")
def hit(body: HitIn):
    return S.decide_hit(body.工程ID, body.键摘要, body.强制未命中)


@router.post("/作废手")
def inv(body: InvalidateIn):
    return S.invalidate(body.工程ID, body.条目ID, body.键摘要)


@router.get("/半编途")
def half_list(工程ID: int = 1):
    return {"列表": S.list_inflight(工程ID)}


@router.post("/半编途/起")
def half_start(body: HalfStartIn):
    return S.start_half(body.工程ID, body.目标键)


@router.post("/半编途/收")
def half_finish(body: HalfFinishIn):
    return S.finish_half(body.半编ID, body.成功)


@router.get("/台账读")
def events(工程ID: int = 1):
    return {"列表": S.list_events(工程ID)}


@router.get("/对照屏")
def verify(工程ID: int = 1):
    return S.get_verify(工程ID)


@router.post("/对照屏")
def verify_set(body: VerifyIn):
    return S.set_verify(body.工程ID, body.投影)


@router.post("/指纹核")
def fp(body: FpIn):
    return S.fingerprint_check(body.工程ID, body.指纹)
