import test from "node:test";
import assert from "node:assert/strict";
import { entityCandidates, resolveEntityIds } from "../src/entities.js";

const states = (...ids) =>
  Object.fromEntries(ids.map((id) => [id, { entity_id: id, state: "on" }]));

test("label-based entity IDs stay the default", () => {
  const ids = resolveEntityIds(
    entityCandidates({ entity: "climate.living_room_radiator" }),
    {},
  );
  assert.deepEqual(ids, {
    climate: "climate.living_room_radiator",
    timerTarget: "number.living_room_radiator_timer_mode_target_temperature",
    timerDuration: "number.living_room_radiator_temporary_mode_duration",
    timerMode: "select.living_room_radiator_temporary_mode",
    battery: "sensor.living_room_radiator_battery",
    source: "select.living_room_radiator_temperature_sensor",
    lock: "switch.living_room_radiator_child_lock",
    window: "switch.living_room_radiator_open_window",
    frost: "number.living_room_radiator_frost_protection_temperature",
  });
});

test("entities named after Zigbee2MQTT properties are found", () => {
  const ids = resolveEntityIds(
    entityCandidates({ entity: "climate.bedroom_radiator" }),
    states(
      "number.bedroom_radiator_timer_mode_target_temp",
      "select.bedroom_radiator_temporary_mode_select",
      "select.bedroom_radiator_temperature_sensor_select",
    ),
  );
  assert.equal(
    ids.timerTarget,
    "number.bedroom_radiator_timer_mode_target_temp",
  );
  assert.equal(ids.timerMode, "select.bedroom_radiator_temporary_mode_select");
  assert.equal(ids.source, "select.bedroom_radiator_temperature_sensor_select");
  assert.equal(
    ids.timerDuration,
    "number.bedroom_radiator_temporary_mode_duration",
  );
});

test("label-based IDs win when both exist", () => {
  const ids = resolveEntityIds(
    entityCandidates({ entity: "climate.bedroom_radiator" }),
    states(
      "select.bedroom_radiator_temporary_mode",
      "select.bedroom_radiator_temporary_mode_select",
    ),
  );
  assert.equal(ids.timerMode, "select.bedroom_radiator_temporary_mode");
});

test("configured entity IDs are used as given", () => {
  const ids = resolveEntityIds(
    entityCandidates({
      entity: "climate.bedroom_radiator",
      source_entity: "select.custom_source",
      timer_mode_entity: "select.custom_timer_mode",
    }),
    states(
      "select.bedroom_radiator_temperature_sensor",
      "select.bedroom_radiator_temporary_mode_select",
    ),
  );
  assert.equal(ids.source, "select.custom_source");
  assert.equal(ids.timerMode, "select.custom_timer_mode");
});
