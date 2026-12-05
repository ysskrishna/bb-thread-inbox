import { useState } from "react";
import {
  AUTO_SETTLE_PRESET_MINUTES,
  formatAutoSettleDuration,
  isValidAutoSettleAfterMinutes,
  MAX_AUTO_SETTLE_AFTER_MINUTES,
  MIN_AUTO_SETTLE_AFTER_MINUTES,
} from "./auto-settle";
import { Select, SelectContent, SelectItem, SelectTrigger } from "./components/Select";

const CUSTOM = "custom";
const ERROR_ID = "auto-settle-minutes-feedback";
const RANGE_HELP = `Enter ${MIN_AUTO_SETTLE_AFTER_MINUTES} to ${MAX_AUTO_SETTLE_AFTER_MINUTES} minutes (${formatAutoSettleDuration(MAX_AUTO_SETTLE_AFTER_MINUTES)})`;

const isPreset = (minutes: number) => (AUTO_SETTLE_PRESET_MINUTES as readonly number[]).includes(minutes);

/**
 * How long a thread may stay inactive before it settles: a preset, or a
 * custom number of minutes. A value that matches no preset shows as Custom.
 */
export function AutoSettleDurationSetting({
  minutes,
  onChange,
}: {
  minutes: number;
  onChange: (minutes: number) => void;
}) {
  const [customChosen, setCustomChosen] = useState(false);
  const custom = customChosen || !isPreset(minutes);
  const valid = isValidAutoSettleAfterMinutes(minutes);

  return (
    <div className="text-xs text-muted-foreground">
      {/* On a narrow card the label wraps above; the controls keep one row. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span id="auto-settle-after-label">Settle after</span>
        <div className="flex min-w-0 items-center gap-2">
          <Select
            value={custom ? CUSTOM : String(minutes)}
            onValueChange={(value) => {
              if (value === CUSTOM) {
                setCustomChosen(true);
                return;
              }
              setCustomChosen(false);
              onChange(Number(value));
            }}
          >
            <SelectTrigger aria-labelledby="auto-settle-after-label" className="h-8 w-40 shrink text-foreground">
              <span>{custom ? "Custom" : formatAutoSettleDuration(minutes)}</span>
            </SelectTrigger>
            <SelectContent align="start">
              {AUTO_SETTLE_PRESET_MINUTES.map((preset) => (
                <SelectItem key={preset} value={String(preset)}>
                  {formatAutoSettleDuration(preset)}
                </SelectItem>
              ))}
              <SelectItem value={CUSTOM}>Custom...</SelectItem>
            </SelectContent>
          </Select>
          {custom ? (
            <>
              <input
                type="number"
                aria-label="Custom minutes before auto-settle"
                min={MIN_AUTO_SETTLE_AFTER_MINUTES}
                max={MAX_AUTO_SETTLE_AFTER_MINUTES}
                step={1}
                value={Number.isNaN(minutes) ? "" : minutes}
                aria-invalid={!valid}
                aria-describedby={ERROR_ID}
                onChange={(event) => onChange(event.target.value === "" ? Number.NaN : Number(event.target.value))}
                className="h-8 w-24 shrink-0 appearance-none rounded-md border border-border bg-background px-2 text-right text-sm tabular-nums text-foreground outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring aria-[invalid=true]:border-destructive [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none"
              />
              <span className="shrink-0">minutes</span>
            </>
          ) : null}
        </div>
      </div>
      {custom ? (
        <div id={ERROR_ID} className="mt-1.5">
          {valid ? (
            <>
              <p className="text-foreground">
                = <b className="font-medium">{formatAutoSettleDuration(minutes)}</b>
              </p>
              <p className="mt-0.5">{RANGE_HELP}</p>
            </>
          ) : (
            <p role="alert" className="text-2xs text-destructive">
              {RANGE_HELP}
            </p>
          )}
        </div>
      ) : null}
      <p className="mt-2 leading-5">
        Threads with no activity for this long move to Settled. Pinned, snoozed, working and waiting threads are never
        settled.
      </p>
    </div>
  );
}
