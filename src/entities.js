/**
 * Related TRVZB entity IDs for a climate entity.
 *
 * Home Assistant derives entity IDs from names, so the same Zigbee2MQTT entity can
 * appear under different IDs: named after its label (`…_temporary_mode`) or after
 * its property (`…_temporary_mode_select`). A configured ID is used as given;
 * otherwise the first candidate that exists wins, and the first one is the default.
 */
export function entityCandidates(config) {
  const base = config.entity.slice("climate.".length);
  const ids = (option, ...defaults) => (option ? [option] : defaults);
  return {
    climate: [config.entity],
    timerTarget: ids(
      config.timer_target_entity,
      `number.${base}_timer_mode_target_temperature`,
      `number.${base}_timer_mode_target_temp`,
    ),
    timerDuration: ids(
      config.timer_duration_entity,
      `number.${base}_temporary_mode_duration`,
    ),
    timerMode: ids(
      config.timer_mode_entity,
      `select.${base}_temporary_mode`,
      `select.${base}_temporary_mode_select`,
    ),
    battery: ids(config.battery_entity, `sensor.${base}_battery`),
    source: ids(
      config.source_entity,
      `select.${base}_temperature_sensor`,
      `select.${base}_temperature_sensor_select`,
    ),
    lock: ids(config.lock_entity, `switch.${base}_child_lock`),
    window: ids(config.window_entity, `switch.${base}_open_window`),
    frost: ids(
      config.frost_entity,
      `number.${base}_frost_protection_temperature`,
    ),
  };
}

/** Pick, for each role, the first candidate present in `states`. */
export function resolveEntityIds(candidates, states = {}) {
  return Object.fromEntries(
    Object.entries(candidates).map(([key, ids]) => [
      key,
      ids.find((id) => states[id]) ?? ids[0],
    ]),
  );
}
