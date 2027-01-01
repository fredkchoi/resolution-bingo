import { MAX_DAY, MIN_DAY } from "@/lib/client";

/** A date box that stays inside its space on an iPhone, and says something there when it's empty (Safari shows a blank box). */
export function DateInput({ value, ...rest }: { value: string } & Omit<React.ComponentProps<"input">, "value" | "type" | "min" | "max">) {
  return (
    <span className="date" data-empty={value ? undefined : ""}>
      <input type="date" min={MIN_DAY} max={MAX_DAY} value={value} {...rest} />
    </span>
  );
}
