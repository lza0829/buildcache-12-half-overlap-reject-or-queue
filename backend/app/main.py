from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import PROJECT_NAME
from app.routers import api
from app.seed import seed_if_empty

seed_if_empty()

app = FastAPI(title=PROJECT_NAME)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.include_router(api.router, prefix="/api")


@app.get("/api/健康")
def health_check():
    return {"产品": PROJECT_NAME, "状态": "正常"}


# 本地交付时若前端已构建（frontend/dist），由同一个 13400 端口直接托管产物，
# 打开 http://127.0.0.1:13400/ 即是完整页面；/api 路由在上面优先注册，不受影响。
# 容器化部署时 api 镜像只拷贝 backend/app，dist 不存在则跳过——前端由 nginx 容器托管。
DIST_DIR = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST_DIR.is_dir():
    assets_dir = DIST_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(full_path: str):
        # 未命中的 /api 路径仍按 API 404 处理，不回退到 index.html。
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")
        index = DIST_DIR / "index.html"
        if not index.is_file():
            raise HTTPException(status_code=404, detail="frontend dist missing")
        return FileResponse(str(index))
