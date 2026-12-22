# Koyna RIFS maintainer docs

![Koyna RIFS](assets/brand/logo-wordmark.svg){ width="320" }

**Koyna RIFS** (Reservoir Inflow Forecasting System) is a public-interest, mass-conserving monitoring and forecasting
platform for Koyna (Shivsagar) Dam, Maharashtra. It shows how much monsoon water the reservoir takes in, holds back and
releases, with a 4-day inflow and level forecast. It is an academic project and a transparency tool for the public
and journalists.

!!! warning "Not an official warning"
    Forecasts here are not official flood warnings. For warnings follow the
    [CWC Flood Forecasting System](https://ffs.india-water.gov.in/) and the Maharashtra Water Resources Department.

## Live

| What | Address |
|---|---|
| Public site (open to everyone, installable app) | <https://koyna-rifs.vercel.app> |
| Admin site (invited officials and maintainers) | <https://koyna-rifs-admin.vercel.app> |
| Public API (read-only, no key) | <https://koyna-rifs-edge.koyna-api.workers.dev/api/v1> |
| Source code | <https://github.com/manasis2125/Koyna-RIPS> |

## Three kinds of number

Every figure the system publishes carries one of three labels, and they are never mixed on one axis without saying so:

- <span class="koyna-label measured">measured</span>: CWC FFS readings for station 032-UKDPUNE (level, storage, inflow
  `FIN`, outflow `FOL`). CWC is the ground truth; missing data stays missing.
- <span class="koyna-label derived">derived</span>: our calculations from measured data, such as the water-balance
  inflow (wb-1.0) and lake evaporation (ew-1.0).
- <span class="koyna-label forecast">forecast</span>: model output (GR4J on bias-corrected ECMWF rain, fc-1.1 and
  ens-1.0), always with the disclaimer.

## Where to start

- New here: [Getting started](getting-started.md), then [Architecture](system.md) and [Data flow](data-flow.md).
- Science: [Models](models/index.md) and the [studies](https://github.com/manasis2125/Koyna-RIPS/tree/main/studies).
- Running the system: [Operations](operations/index.md).
- Building on the data: [API reference](reference/api.md).
- Why things are the way they are: [Decision log](DECISIONS.md).
