/**
 * Values of the TRVZB temperature sensor select.
 *
 * Older Zigbee2MQTT converters report `internal` and `external`. Current ones
 * report `local_temperature` and `remote_temperature`, plus
 * `remote_source_offline` while the external sensor is unreachable and the
 * valve falls back to its built-in sensor. That value is a state the valve
 * reports, not a choice.
 */
const KINDS = {
  internal: "internal",
  local_temperature: "internal",
  external: "external",
  remote_temperature: "external",
  remote_source_offline: "external_offline",
};

/** `internal`, `external`, `external_offline`, or undefined for an unknown value. */
export function sourceKind(value) {
  return Object.hasOwn(KINDS, value) ? KINDS[value] : undefined;
}

/** Options to show: a reported-only state appears, disabled, only while it is current. */
export function selectableSources(options, current) {
  return options
    .map((value) => ({
      value,
      kind: sourceKind(value),
      disabled: sourceKind(value) === "external_offline",
    }))
    .filter((option) => !option.disabled || option.value === current);
}
