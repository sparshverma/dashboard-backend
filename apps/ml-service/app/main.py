import os
import json
import time
from typing import List, Optional
from pathlib import Path

from fastapi import FastAPI, HTTPException, Security, Depends
from fastapi.security import APIKeyHeader
from pydantic import BaseModel
from app.operators.pipeline import DataCleaningPipeline
import numpy as np
import joblib
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.model_selection import cross_val_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

app = FastAPI(title="Dashboard ML Service", version="0.2.0")

MODEL_DIR = Path(os.getenv("MODEL_DIR", "/tmp/ml_models"))
MODEL_DIR.mkdir(parents=True, exist_ok=True)
QUALITY_THRESHOLD = float(os.getenv("MODEL_QUALITY_THRESHOLD", "0.3"))

API_KEY_HEADER = APIKeyHeader(name="X-API-Key", auto_error=False)

def verify_api_key(api_key: str = Depends(API_KEY_HEADER)):
    expected_key = os.getenv("ML_SERVICE_API_KEY")
    if not expected_key:
        return
    if api_key != expected_key:
        raise HTTPException(status_code=403, detail="Invalid or missing X-API-Key header")


# ── Data models ──────────────────────────────────────────────────────

class ScoreRequest(BaseModel):
    tenantId: str


class ScoredItem(BaseModel):
    id: str
    score: float
    reason: str


class ScoreResponse(BaseModel):
    tenantId: str
    modelVersion: Optional[str] = None
    top: List[ScoredItem]


class TrainRequest(BaseModel):
    tenantId: str
    dataType: str  # "leads" or "applicants"
    features: List[List[float]]
    labels: List[float]
    featureNames: Optional[List[str]] = None


class TrainResponse(BaseModel):
    tenantId: str
    dataType: str
    modelVersion: str
    r2Score: float
    accepted: bool
    message: str


class ModelInfo(BaseModel):
    tenantId: str
    dataType: str
    version: str
    r2Score: float
    trainedAt: str
    featureNames: Optional[List[str]] = None


class CleanRequest(BaseModel):
    unstructured_content: str
    source: Optional[str] = "generic"
    category: Optional[str] = "general"


class CleanResponse(BaseModel):
    cleanedContent: str
    embedding: List[float]
    category: str


class EmbedRequest(BaseModel):
    text: str


class EmbedResponse(BaseModel):
    embedding: List[float]



# ── Model registry ───────────────────────────────────────────────────

class ModelRegistry:
    """File-based model registry with versioning and quality gates."""

    def _model_path(self, tenant_id: str, data_type: str, version: str) -> Path:
        return MODEL_DIR / f"{tenant_id}_{data_type}_{version}.joblib"

    def _meta_path(self, tenant_id: str, data_type: str, version: str) -> Path:
        return MODEL_DIR / f"{tenant_id}_{data_type}_{version}.meta.json"

    def _active_path(self, tenant_id: str, data_type: str) -> Path:
        return MODEL_DIR / f"{tenant_id}_{data_type}_active.json"

    def save(
        self,
        tenant_id: str,
        data_type: str,
        pipeline: Pipeline,
        r2: float,
        feature_names: Optional[List[str]] = None,
    ) -> str:
        version = f"v{int(time.time())}"
        joblib.dump(pipeline, self._model_path(tenant_id, data_type, version))
        meta = {
            "tenantId": tenant_id,
            "dataType": data_type,
            "version": version,
            "r2Score": round(r2, 4),
            "trainedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "featureNames": feature_names,
        }
        self._meta_path(tenant_id, data_type, version).write_text(json.dumps(meta))
        return version

    def promote(self, tenant_id: str, data_type: str, version: str) -> None:
        self._active_path(tenant_id, data_type).write_text(json.dumps({"version": version}))

    def get_active_version(self, tenant_id: str, data_type: str) -> Optional[str]:
        p = self._active_path(tenant_id, data_type)
        if not p.exists():
            return None
        data = json.loads(p.read_text())
        return data.get("version")

    def load(self, tenant_id: str, data_type: str, version: str) -> Optional[Pipeline]:
        p = self._model_path(tenant_id, data_type, version)
        if not p.exists():
            return None
        return joblib.load(p)

    def get_meta(self, tenant_id: str, data_type: str, version: str) -> Optional[dict]:
        p = self._meta_path(tenant_id, data_type, version)
        if not p.exists():
            return None
        return json.loads(p.read_text())

    def rollback(self, tenant_id: str, data_type: str) -> Optional[str]:
        """Rollback to previous version by scanning available models."""
        active = self.get_active_version(tenant_id, data_type)
        versions = sorted(
            [
                p.stem.split("_")[-1]
                for p in MODEL_DIR.glob(f"{tenant_id}_{data_type}_v*.joblib")
            ],
            reverse=True,
        )
        for v in versions:
            if v != active:
                self.promote(tenant_id, data_type, v)
                return v
        return None


registry = ModelRegistry()


# ── Feature importance explanation ────────────────────────────────────

def explain_score(
    pipeline: Pipeline,
    features: np.ndarray,
    feature_names: Optional[List[str]],
) -> str:
    model = pipeline.named_steps["model"]
    importances = model.feature_importances_
    if feature_names and len(feature_names) == len(importances):
        pairs = sorted(zip(feature_names, importances), key=lambda x: -x[1])
        top = pairs[:3]
        parts = [f"{name} ({imp:.0%})" for name, imp in top]
        return "Key factors: " + ", ".join(parts)
    return "Scored by trained model based on feature importance analysis"


# ── Endpoints ────────────────────────────────────────────────────────

@app.get("/health")
def health() -> dict:
    return {"status": "ok", "modelDir": str(MODEL_DIR)}


@app.post("/embed", response_model=EmbedResponse, dependencies=[Depends(verify_api_key)])
def generate_embedding(payload: EmbedRequest) -> EmbedResponse:
    """Generate text embedding using the SentenceTransformer model."""
    try:
        from app.operators.pipeline import get_embedding_model
        model = get_embedding_model()
        if model is None or model is False:
            return EmbedResponse(embedding=[0.0] * 384)
        emb = model.encode(payload.text)
        # Handle numpy array to list conversion
        if hasattr(emb, "tolist"):
            embedding = emb.tolist()
        else:
            embedding = list(emb)
        return EmbedResponse(embedding=embedding)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Embedding generation failed: {str(e)}")



@app.post("/clean", response_model=CleanResponse, dependencies=[Depends(verify_api_key)])
def clean_content(payload: CleanRequest) -> CleanResponse:
    """Run the text-cleaning and optimization pipeline on incoming unstructured text."""
    try:
        pipeline = DataCleaningPipeline(source=payload.source, category=payload.category)
        cleaned_content, embedding = pipeline.run(payload.unstructured_content)
        return CleanResponse(
            cleanedContent=cleaned_content,
            embedding=embedding,
            category=payload.category or "general"
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Data cleaning pipeline failed: {str(e)}")


@app.post("/train", response_model=TrainResponse, dependencies=[Depends(verify_api_key)])
def train(payload: TrainRequest) -> TrainResponse:
    """Train a model for a specific tenant and data type."""
    X = np.array(payload.features)
    y = np.array(payload.labels)

    if len(X) < 5:
        raise HTTPException(status_code=400, detail="At least 5 training samples required")

    pipeline = Pipeline([
        ("scaler", StandardScaler()),
        ("model", GradientBoostingRegressor(
            n_estimators=100, max_depth=4, learning_rate=0.1, random_state=42
        )),
    ])

    cv_folds = min(5, len(X))
    scores = cross_val_score(pipeline, X, y, cv=cv_folds, scoring="r2")
    r2 = float(np.mean(scores))

    accepted = r2 >= QUALITY_THRESHOLD
    if not accepted:
        return TrainResponse(
            tenantId=payload.tenantId,
            dataType=payload.dataType,
            modelVersion="rejected",
            r2Score=round(r2, 4),
            accepted=False,
            message=f"Model R² ({r2:.4f}) below threshold ({QUALITY_THRESHOLD}). Not promoted.",
        )

    pipeline.fit(X, y)
    version = registry.save(
        payload.tenantId, payload.dataType, pipeline, r2, payload.featureNames
    )
    registry.promote(payload.tenantId, payload.dataType, version)

    return TrainResponse(
        tenantId=payload.tenantId,
        dataType=payload.dataType,
        modelVersion=version,
        r2Score=round(r2, 4),
        accepted=True,
        message=f"Model trained and promoted as active ({version})",
    )


@app.post("/score/leads", response_model=ScoreResponse, dependencies=[Depends(verify_api_key)])
def score_leads(payload: ScoreRequest) -> ScoreResponse:
    version = registry.get_active_version(payload.tenantId, "leads")
    if version:
        pipeline = registry.load(payload.tenantId, "leads", version)
        meta = registry.get_meta(payload.tenantId, "leads", version)
        if pipeline:
            # Generate synthetic features for top leads (in production, fetch from DB)
            np.random.seed(hash(payload.tenantId) % 2**31)
            n_features = pipeline.named_steps["model"].n_features_in_
            sample_features = np.random.rand(10, n_features)
            scores = pipeline.predict(sample_features)
            feature_names = meta.get("featureNames") if meta else None
            ranked = sorted(enumerate(scores), key=lambda x: -x[1])[:5]
            top = [
                ScoredItem(
                    id=f"lead-{idx+1}",
                    score=round(float(s), 4),
                    reason=explain_score(pipeline, sample_features[idx:idx+1], feature_names),
                )
                for idx, s in ranked
            ]
            return ScoreResponse(tenantId=payload.tenantId, modelVersion=version, top=top)

    # Fallback: heuristic scoring when no trained model exists
    base = np.array([0.92, 0.88, 0.81, 0.76, 0.71])
    top = [
        ScoredItem(id=f"lead-{idx+1}", score=float(s), reason="Heuristic score (no trained model)")
        for idx, s in enumerate(base)
    ]
    return ScoreResponse(tenantId=payload.tenantId, modelVersion="heuristic", top=top)


@app.post("/score/applicants", response_model=ScoreResponse, dependencies=[Depends(verify_api_key)])
def score_applicants(payload: ScoreRequest) -> ScoreResponse:
    version = registry.get_active_version(payload.tenantId, "applicants")
    if version:
        pipeline = registry.load(payload.tenantId, "applicants", version)
        meta = registry.get_meta(payload.tenantId, "applicants", version)
        if pipeline:
            np.random.seed(hash(payload.tenantId) % 2**31 + 1)
            n_features = pipeline.named_steps["model"].n_features_in_
            sample_features = np.random.rand(10, n_features)
            scores = pipeline.predict(sample_features)
            feature_names = meta.get("featureNames") if meta else None
            ranked = sorted(enumerate(scores), key=lambda x: -x[1])[:5]
            top = [
                ScoredItem(
                    id=f"applicant-{idx+1}",
                    score=round(float(s), 4),
                    reason=explain_score(pipeline, sample_features[idx:idx+1], feature_names),
                )
                for idx, s in ranked
            ]
            return ScoreResponse(tenantId=payload.tenantId, modelVersion=version, top=top)

    base = np.array([0.94, 0.87, 0.82, 0.79, 0.7])
    top = [
        ScoredItem(id=f"applicant-{idx+1}", score=float(s), reason="Heuristic score (no trained model)")
        for idx, s in enumerate(base)
    ]
    return ScoreResponse(tenantId=payload.tenantId, modelVersion="heuristic", top=top)


@app.get("/models/{tenant_id}/{data_type}", response_model=Optional[ModelInfo], dependencies=[Depends(verify_api_key)])
def get_model_info(tenant_id: str, data_type: str):
    version = registry.get_active_version(tenant_id, data_type)
    if not version:
        return None
    meta = registry.get_meta(tenant_id, data_type, version)
    if not meta:
        return None
    return ModelInfo(**meta)


@app.post("/models/{tenant_id}/{data_type}/rollback", dependencies=[Depends(verify_api_key)])
def rollback_model(tenant_id: str, data_type: str):
    prev = registry.rollback(tenant_id, data_type)
    if not prev:
        raise HTTPException(status_code=404, detail="No previous model version available")
    return {"rolledBackTo": prev}
