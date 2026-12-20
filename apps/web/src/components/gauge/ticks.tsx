// no-literals: gauge-ui drawing code (gauge-ui.dev), copied in; figures come in as props
"use client"

import { cn } from "@/lib/cn"
import { clamp, cutValues, foldValue, stepValues } from "./math"
import type { GaugeContextValue } from "./context"
import {
  fadeColor,
  fontClass,
  weightClass,
  type FontFamily,
  type FontWeight,
  type StrokeCap,
  type TextAnchor,
  type ValueColor,
} from "./utils"

import { useGauge } from "./context"

const ON_TICK = 1e-9

const tickValues = ({ min, max, scale }: GaugeContextValue, count: number) => {
  const values = stepValues(min, max, count)
  if (scale.closed) values.pop()
  return values
}

type CrossLineProps = {
  /** Length of each line across the scale: along the radius of a dial. */
  length?: number
  width?: number
  /** One colour, or a function of each line's value to colour some apart:
      the ticks inside a range, or each in the colour of its zone. */
  color?: ValueColor
  opacity?: number
  cap?: StrokeCap
  /** Offset of the line's midpoint from the scale's reference line. */
  offset?: number
}

const CrossLines = ({
  values,
  length = 12,
  lengthOf,
  width = 2,
  color = "currentColor",
  opacity = 1,
  cap = "round",
  offset = 0,
}: CrossLineProps & {
  values: number[]
  /** A length per line, in place of `length`. */
  lengthOf?: (value: number) => number
}) => {
  const { scale, positionOf } = useGauge()
  const each = typeof color === "function" ? color : undefined

  return (
    <g
      stroke={typeof color === "string" ? color : undefined}
      strokeOpacity={opacity}
      strokeWidth={width}
      strokeLinecap={cap}
    >
      {values.map((value, i) => {
        const half = (lengthOf?.(value) ?? length) / 2
        const a = scale.point(positionOf(value), offset - half)
        const b = scale.point(positionOf(value), offset + half)
        return (
          <line
            key={i}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke={each?.(value)}
          />
        )
      })}
    </g>
  )
}

export type GaugeTicksProps = CrossLineProps & {
  /** Number of intervals across the domain; renders `count + 1` ticks. */
  count?: number
}

/** Evenly spaced tick marks along the whole scale. */
export const GaugeTicks = ({ count = 10, ...props }: GaugeTicksProps) => {
  const gauge = useGauge()
  return <CrossLines values={tickValues(gauge, count)} {...props} />
}

export type GaugeTickFillProps = Omit<CrossLineProps, "color"> & {
  /** Number of intervals across the domain; renders `count + 1` ticks. */
  count?: number
  /** Where the lit stretch starts. Defaults to the start of the gauge's
      range, or `min` on a single value. */
  from?: number
  /** Where it ends. Defaults to the current value, or a range's far end. */
  to?: number
  /**
   * `fill` lights every tick from `from` to `to`, as an arc would fill.
   * `nearest` lights only the tick nearest each end: on a single value a
   * pointer made of ticks, on a range one at either end.
   */
  mode?: "fill" | "nearest"
  /** Colour of the lit ticks: one, or a function of each tick's value, so a
      fill can run through zones or a gradient. */
  color?: ValueColor
  /** Colour of the ticks left unlit. Defaults to a faint `currentColor`. */
  dimColor?: ValueColor
  /** Length of a lit tick, for meters whose live segments stand out.
      Defaults to `length`. */
  litLength?: number
}

/**
 * Ticks that are the fill: the whole sweep is ticked, and those between the
 * ends of the value are lit while the rest stay dim. It follows the value
 * frame by frame as `GaugeArc` does, fills a range between its ends, and on
 * a wrapped gauge runs forward from the start across the seam. With
 * `mode="nearest"` it lights a single tick at each end instead, for a
 * pointer drawn in ticks. Lit and dim colours can each be a function of the
 * tick's value, so one primitive covers segmented meters, LED rings, zoned
 * dials and dot-matrix pointers.
 */
export const GaugeTickFill = ({
  count = 40,
  from,
  to,
  mode = "fill",
  color = "currentColor",
  dimColor = fadeColor("currentColor", 15),
  length = 12,
  litLength = length,
  ...props
}: GaugeTickFillProps) => {
  const gauge = useGauge()
  const values = tickValues(gauge, count)
  const steps = Math.max(1, Math.round(count))
  const span = gauge.max - gauge.min
  const stepOf = (v: number) => {
    const at = span === 0 ? 0 : ((v - gauge.min) / span) * steps
    const tick = Math.round(at)
    return Math.abs(at - tick) < ON_TICK ? tick : at
  }
  const tail = stepOf(from ?? gauge.from)
  const head = stepOf(to ?? gauge.value)

  const ahead = (i: number) => foldValue(i - tail, 0, steps)
  const between = (i: number) =>
    gauge.wrap
      ? ahead(i) <= ahead(head)
      : i >= Math.min(tail, head) && i <= Math.max(tail, head)

  const nearestTo = (at: number) => {
    if (!gauge.wrap) return clamp(Math.ceil(at - 0.5), 0, values.length - 1)
    const turn = foldValue(at, 0, steps)
    return turn >= steps - 0.5 ? 0 : Math.ceil(turn - 0.5)
  }
  const ends =
    mode === "nearest"
      ? new Set(
          gauge.range || from !== undefined
            ? [nearestTo(tail), nearestTo(head)]
            : [nearestTo(head)]
        )
      : null

  const lit = new Map(
    values.map((v, i) => [v, ends ? ends.has(i) : between(i)] as const)
  )
  const paint = (c: ValueColor, v: number) =>
    typeof c === "function" ? c(v) : c

  return (
    <CrossLines
      values={values}
      length={length}
      lengthOf={(v) => (lit.get(v) ? litLength : length)}
      color={(v) => paint(lit.get(v) ? color : dimColor, v)}
      {...props}
    />
  )
}

export type GaugeMarksProps = CrossLineProps & {
  /** Domain values to mark, for example the cutoffs between zones. */
  values?: number[]
  /**
   * Cut the domain into this many equal segments instead: the marks fall
   * between the segments, none at the two ends. On a closed ring the seam is
   * cut too, since the last segment meets the first there. Drawn in the
   * surface's colour over a band, they slice it the way a water ring is cut
   * into glasses.
   */
  count?: number
}

/** Marks across the scale at arbitrary domain values, or at equal cuts of
    the domain. */
export const GaugeMarks = ({ values, count, ...props }: GaugeMarksProps) => {
  const { min, max, scale } = useGauge()
  const marks =
    values ??
    (count && count > 1
      ? [...(scale.closed ? [min] : []), ...cutValues(min, max, count)]
      : [])
  return <CrossLines values={marks} {...props} />
}

export type GaugeTickLabelsProps = {
  count?: number
  /** Offset of the label from the scale's reference line. */
  offset?: number
  /** Which edge of each label sits at its point: `end` lines labels up
      against the left of a vertical bar. */
  anchor?: TextAnchor
  fontSize?: number
  /** One colour, or a function of each label's value. */
  color?: ValueColor
  font?: FontFamily
  weight?: FontWeight
  decimals?: number
  format?: (value: number) => string
}

/** Numeric labels at evenly spaced values along the scale. */
export const GaugeTickLabels = ({
  count = 10,
  offset = -48,
  anchor = "middle",
  fontSize = 16,
  color = "currentColor",
  font = "sans",
  weight = "medium",
  decimals = 0,
  format,
}: GaugeTickLabelsProps) => {
  const gauge = useGauge()
  const { scale, positionOf } = gauge
  const values = tickValues(gauge, count)
  const each = typeof color === "function" ? color : undefined

  return (
    <g
      fill={typeof color === "string" ? color : undefined}
      fontSize={fontSize}
      textAnchor={anchor}
      dominantBaseline="central"
      className={cn(fontClass[font], weightClass[weight], "tabular-nums")}
    >
      {values.map((value, i) => {
        const p = scale.point(positionOf(value), offset)
        return (
          <text key={i} x={p.x} y={p.y} fill={each?.(value)}>
            {format ? format(value) : value.toFixed(decimals)}
          </text>
        )
      })}
    </g>
  )
}
