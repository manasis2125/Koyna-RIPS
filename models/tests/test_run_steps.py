"""Run steps are recorded, and a database without them never breaks a run. Run: python models/tests/test_run_steps.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_forecast_run import FakeOM, FakeStore, go  # noqa: E402
from koyna_model.forecast_fetch import FetchError  # noqa: E402


class StepStore(FakeStore):
    def __init__(self, **k):
        super().__init__(**k)
        self.steps, self.linked = [], []

    def step_begin(self, key, step):
        self.steps.append({"step": step, "status": "running"})
        return len(self.steps)

    def step_end(self, step_id, status, detail, error):
        self.steps[step_id - 1].update(status=status, detail=detail, error=error)

    def step_link(self, key, run_id):
        self.linked.append(run_id)


def test_ok_run_closes_every_step():
    st = StepStore()
    res = go(st)
    assert res.status == "ok" and st.linked == [res.run_id]
    assert [s["step"] for s in st.steps] == ["Find weather run", "Read lake level", "Warm up GR4J", "Fetch forecast rain",
                                             "Run GR4J", "Route the lake", "Lake evaporation", "Save results"]
    assert not [s for s in st.steps if s["status"] == "running"]
    assert len(st.steps[4]["detail"]["inflow_cumecs"]) == 4


def test_failure_lands_on_the_step_that_failed():
    st = StepStore()
    assert go(st, FakeOM(fail_forecast=FetchError("http_503"))).status == "failed"
    assert st.steps[-1]["step"] == "Fetch forecast rain"
    assert st.steps[-1]["status"] == "failed" and st.steps[-1]["error"] == "http_503"


def test_missing_table_does_not_break_the_run():
    class Old(StepStore):
        def step_begin(self, key, step):
            raise RuntimeError("function ops.step_begin does not exist")
    assert go(Old()).status == "ok"


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f) and f.__module__ == "__main__":
            f()
            print("ok", name)
