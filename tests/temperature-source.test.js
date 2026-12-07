import test from "node:test";
import assert from "node:assert/strict";
import { sourceKind, selectableSources } from "../src/temperature-source.js";

test("both Zigbee2MQTT value sets map to the same sources", () => {
  assert.equal(sourceKind("internal"), "internal");
  assert.equal(sourceKind("local_temperature"), "internal");
  assert.equal(sourceKind("external"), "external");
  assert.equal(sourceKind("remote_temperature"), "external");
  assert.equal(sourceKind("remote_source_offline"), "external_offline");
  assert.equal(sourceKind("unknown"), undefined);
  assert.equal(sourceKind(undefined), undefined);
});

test("an offline external sensor is listed only while the valve reports it", () => {
  const options = [
    "local_temperature",
    "remote_temperature",
    "remote_source_offline",
  ];
  assert.deepEqual(selectableSources(options, "remote_temperature"), [
    { value: "local_temperature", kind: "internal", disabled: false },
    { value: "remote_temperature", kind: "external", disabled: false },
  ]);
  assert.deepEqual(selectableSources(options, "remote_source_offline"), [
    { value: "local_temperature", kind: "internal", disabled: false },
    { value: "remote_temperature", kind: "external", disabled: false },
    {
      value: "remote_source_offline",
      kind: "external_offline",
      disabled: true,
    },
  ]);
  assert.deepEqual(selectableSources(["internal", "external"], "internal"), [
    { value: "internal", kind: "internal", disabled: false },
    { value: "external", kind: "external", disabled: false },
  ]);
  assert.deepEqual(selectableSources(["other"], "other"), [
    { value: "other", kind: undefined, disabled: false },
  ]);
});
