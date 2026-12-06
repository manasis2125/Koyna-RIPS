"""GR4J daily rainfall–runoff model (Perrin, Michel & Andréassian 2003) with strict mass accounting.

State per unit: production store S (mm), routing store R (mm), and the two unit-hydrograph buffers.
Every step returns its fluxes, and the balance

    P − Ea − Q + X  =  ΔS + ΔR + ΔUH          (mm over the unit's land area)

closes to machine precision, where X is the groundwater exchange ACTUALLY applied (x2 = 0 → X = 0;
the classic code truncates negative stores, so the applied exchange is tracked, not assumed).

Parameters
  x1  production store capacity (mm)        — prior from CN: S = 25400/CN − 254 (koyna_units_cn.csv)
  x2  groundwater exchange coefficient (mm/d) — fixed 0 unless an exchange is evidenced (spec §3.1)
  x3  routing store capacity (mm)
  x4  unit-hydrograph time base (days)
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np


def _sh1(t, x4):
    if t <= 0: return 0.0
    if t < x4: return (t / x4) ** 2.5
    return 1.0


def _sh2(t, x4):
    if t <= 0: return 0.0
    if t < x4: return 0.5 * (t / x4) ** 2.5
    if t < 2 * x4: return 1.0 - 0.5 * (2 - t / x4) ** 2.5
    return 1.0


def uh_ordinates(x4: float):
    n1, n2 = int(np.ceil(x4)), int(np.ceil(2 * x4))
    uh1 = np.array([_sh1(i, x4) - _sh1(i - 1, x4) for i in range(1, n1 + 1)])
    uh2 = np.array([_sh2(i, x4) - _sh2(i - 1, x4) for i in range(1, n2 + 1)])
    return uh1, uh2


@dataclass
class GR4JState:
    S: float
    R: float
    buf1: np.ndarray
    buf2: np.ndarray

    def storage_mm(self) -> float:
        return self.S + self.R + float(self.buf1.sum()) + float(self.buf2.sum())


@dataclass
class GR4J:
    x1: float
    x2: float
    x3: float
    x4: float
    uh1: np.ndarray = field(init=False)
    uh2: np.ndarray = field(init=False)

    def __post_init__(self):
        if self.x1 <= 0 or self.x3 <= 0 or self.x4 < 0.5:
            raise ValueError(f"invalid GR4J parameters x1={self.x1}, x3={self.x3}, x4={self.x4}")
        self.uh1, self.uh2 = uh_ordinates(self.x4)

    def initial_state(self, s_frac: float = 0.5, r_frac: float = 0.4) -> GR4JState:
        return GR4JState(S=s_frac * self.x1, R=r_frac * self.x3,
                         buf1=np.zeros(len(self.uh1)), buf2=np.zeros(len(self.uh2)))

    def step(self, st: GR4JState, P: float, E: float) -> dict:
        x1, x2, x3 = self.x1, self.x2, self.x3
        store0 = st.storage_mm()
        # interception / net rainfall
        if P >= E:
            Pn, En, Ei = P - E, 0.0, E
        else:
            Pn, En, Ei = 0.0, E - P, P
        # production store
        Ps = Es = 0.0
        if Pn > 0:
            tw = np.tanh(Pn / x1)
            Ps = x1 * (1 - (st.S / x1) ** 2) * tw / (1 + st.S / x1 * tw)
        if En > 0:
            te = np.tanh(En / x1)
            Es = st.S * (2 - st.S / x1) * te / (1 + (1 - st.S / x1) * te)
        S = st.S + Ps - Es
        perc = S * (1 - (1 + (4.0 / 9.0 * S / x1) ** 4) ** -0.25)
        S -= perc
        Pr = perc + (Pn - Ps)
        # unit hydrographs (buffers hold water already routed but not yet released)
        b1 = st.buf1 + 0.9 * Pr * self.uh1
        b2 = st.buf2 + 0.1 * Pr * self.uh2
        Q9, Q1 = b1[0], b2[0]
        b1 = np.append(b1[1:], 0.0); b2 = np.append(b2[1:], 0.0)
        # exchange and routing store (track the exchange actually applied)
        F = x2 * (st.R / x3) ** 3.5
        R_pre = st.R + Q9
        R = max(0.0, R_pre + F)
        Xr = R - R_pre
        Qr = R * (1 - (1 + (R / x3) ** 4) ** -0.25)
        R -= Qr
        Qd = max(0.0, Q1 + F)
        Xd = Qd - Q1
        Q = Qr + Qd
        st.S, st.R, st.buf1, st.buf2 = S, R, b1, b2
        Ea = Ei + Es
        X = Xr + Xd
        resid = P - Ea - Q + X - (st.storage_mm() - store0)
        return {"Q": Q, "Ea": Ea, "X": X, "resid": resid}


def simulate(model: GR4J, P: np.ndarray, E: np.ndarray, state: GR4JState | None = None) -> dict:
    """Run a series. Returns arrays Q, Ea, X, resid (mm/day), the final state and the storage change."""
    st = state or model.initial_state()
    s0 = st.storage_mm()
    n = len(P)
    out = {k: np.zeros(n) for k in ("Q", "Ea", "X", "resid")}
    for t in range(n):
        f = model.step(st, float(P[t]), float(E[t]))
        for k in out:
            out[k][t] = f[k]
    out["state"] = st
    out["dS_total"] = st.storage_mm() - s0
    return out
