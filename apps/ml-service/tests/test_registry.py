"""Tests for the ModelRegistry class."""

import json
import time

import numpy as np
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from app.main import ModelRegistry


def _make_pipeline(n_features: int = 3) -> Pipeline:
    np.random.seed(0)
    X = np.random.rand(20, n_features)
    y = np.random.rand(20)
    pipe = Pipeline([("scaler", StandardScaler()), ("model", GradientBoostingRegressor(n_estimators=10, random_state=0))])
    pipe.fit(X, y)
    return pipe


class TestModelRegistry:
    def test_save_and_load(self, isolated_model_dir):
        reg = ModelRegistry()
        pipe = _make_pipeline()
        version = reg.save("t1", "leads", pipe, 0.85, ["a", "b", "c"])

        loaded = reg.load("t1", "leads", version)
        assert loaded is not None
        assert hasattr(loaded, "predict")

    def test_promote_and_get_active(self, isolated_model_dir):
        reg = ModelRegistry()
        pipe = _make_pipeline()
        v = reg.save("t1", "leads", pipe, 0.9)
        assert reg.get_active_version("t1", "leads") is None

        reg.promote("t1", "leads", v)
        assert reg.get_active_version("t1", "leads") == v

    def test_meta_persisted(self, isolated_model_dir):
        reg = ModelRegistry()
        pipe = _make_pipeline()
        v = reg.save("t1", "applicants", pipe, 0.75, ["x", "y", "z"])

        meta = reg.get_meta("t1", "applicants", v)
        assert meta is not None
        assert meta["tenantId"] == "t1"
        assert meta["dataType"] == "applicants"
        assert meta["r2Score"] == 0.75
        assert meta["featureNames"] == ["x", "y", "z"]
        assert meta["version"] == v

    def test_load_nonexistent_returns_none(self, isolated_model_dir):
        reg = ModelRegistry()
        assert reg.load("t1", "leads", "v000") is None
        assert reg.get_meta("t1", "leads", "v000") is None

    def test_get_active_version_no_file(self, isolated_model_dir):
        reg = ModelRegistry()
        assert reg.get_active_version("t1", "leads") is None

    def test_rollback_returns_previous_version(self, isolated_model_dir):
        reg = ModelRegistry()
        pipe = _make_pipeline()

        v1 = reg.save("t1", "leads", pipe, 0.8)
        reg.promote("t1", "leads", v1)

        time.sleep(1.1)
        v2 = reg.save("t1", "leads", pipe, 0.85)
        reg.promote("t1", "leads", v2)

        rolled = reg.rollback("t1", "leads")
        assert rolled == v1
        assert reg.get_active_version("t1", "leads") == v1

    def test_rollback_no_previous_returns_none(self, isolated_model_dir):
        reg = ModelRegistry()
        pipe = _make_pipeline()
        v = reg.save("t1", "leads", pipe, 0.8)
        reg.promote("t1", "leads", v)

        assert reg.rollback("t1", "leads") is None
