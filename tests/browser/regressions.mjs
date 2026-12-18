import { fileURLToPath } from "node:url";
import { radiatorStates, propertyNamedStates } from "./fixtures.js";
import { chromium } from "playwright";
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      locale: "en-US",
      viewport: { width: 430, height: 1100 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("http://ha-test.invalid/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Card regression tests</title><style>body{margin:12px;font-family:Arial}ha-card{display:block}trvzb-control-card{display:block;max-width:420px}body{--primary-color:#03a9f4}</style>",
      }),
    );
    await page.goto("http://ha-test.invalid/");
    await page.addScriptTag({
      path: fileURLToPath(
        new URL("../../dist/trvzb-control-card.js", import.meta.url),
      ),
    });
    await page.evaluate((states) => {
      window.deviceWrites = [];
      window.dashboard = {
        views: [
          {
            cards: [
              {
                type: "custom:trvzb-control-card",
                entity: "climate.living_room_radiator",
                card_id: "test",
                dashboard: "dashboard-temperature",
              },
            ],
          },
        ],
      };
      const card = document.createElement("trvzb-control-card");
      card.setConfig({
        ...window.dashboard.views[0].cards[0],
        temperatures: [
          { id: "sleep", nameKey: "preset_sleep", temp: 16 },
          { id: "home", nameKey: "preset_home", temp: 19 },
        ],
      });
      const hass = {
        states,
        connected: true,
        locale: { language: "en", time_format: "language" },
        user: { is_admin: true },
        config: { time_zone: "Europe/Prague" },
      };
      hass.callService = async (...args) => {
        window.deviceWrites.push(args);
        throw Error("Device writes forbidden in this test");
      };
      hass.callWS = async (message) => {
        if (message.type === "lovelace/config")
          return structuredClone(window.dashboard);
        if (message.type === "lovelace/config/save") {
          window.dashboard = structuredClone(message.config);
          return null;
        }
        throw Error("Unexpected request");
      };
      document.body.append(card);
      window.card = card;
      window.hass = hass;
      card.hass = hass;
    }, radiatorStates());
    const card = page.locator("trvzb-control-card");
    const assert = (condition, message) => {
      if (!condition) throw Error(message);
    };
    assert(
      await page.evaluate(
        () => !isSecureContext && crypto.randomUUID === undefined,
      ),
      "Must reproduce insecure HTTP environment",
    );
    await page.evaluate(() => {
      window.moreInfoEvents = [];
      document.addEventListener("hass-more-info", (event) =>
        window.moreInfoEvents.push(event.detail.entityId),
      );
    });
    await card.locator(".device-name").click();
    await card.locator(".device-name").press("Enter");
    assert(
      await page.evaluate(
        () =>
          window.moreInfoEvents.length === 2 &&
          window.moreInfoEvents.every(
            (id) => id === "climate.living_room_radiator",
          ),
      ),
      "Header must open native entity more-info by click and keyboard",
    );
    await card.locator("#schedule-section>summary").click();
    await card.locator('[data-day="0"]').click();
    assert(
      (await card.locator('input[type="time"]').count()) === 0,
      "Native OS picker must be absent",
    );
    assert(
      (await card.locator(".time-meridiem").count()) === 0,
      "Default English HA locale must use 24h despite en-US browser",
    );
    await card.locator("#add-temperature").click();
    assert(
      (await card.locator("#preset-name").inputValue()) === "",
      "New temperature name must be blank",
    );
    await card.locator("#preset-name").fill("Morning test");
    await card.locator("#preset-temp").fill("21.5");
    await card.locator("#confirm-preset").click();
    assert(
      (await card.locator(".temperature-row").count()) === 3,
      "New preset not added on HTTP",
    );
    await card.locator("#save-schedule").click();
    await page.waitForFunction(() => !window.card._busy);
    assert(
      await page.evaluate(() =>
        window.dashboard.views[0].cards[0].temperatures.some(
          (p) => p.name === "Morning test",
        ),
      ),
      "New preset not persisted",
    );
    assert(
      await page.evaluate(() => window.deviceWrites.length === 0),
      "Unused preset must not rewrite device schedules",
    );
    const start = card.locator('[data-period="0"] [data-field="start"]');
    const end = card.locator('[data-period="0"] [data-field="end"]');
    await start.focus();
    await start.evaluate((el) => (window.originalTimeInput = el));
    await start.press("ControlOrMeta+A");
    await page.keyboard.type("11:00");
    assert(
      await start.evaluate(
        (el) =>
          el === window.originalTimeInput &&
          el.getRootNode().activeElement === el,
      ),
      "Typing recreated the input or stole focus",
    );
    await start.press("Tab");
    assert(
      await end.evaluate((el) => el.getRootNode().activeElement === el),
      "Tab must focus the existing end field",
    );
    assert(
      await card.locator("#save-schedule").isDisabled(),
      "Temporarily invalid interval must block saving",
    );
    await end.fill("12:00");
    await end.press("Tab");
    assert(
      await page.evaluate(
        () =>
          window.card._week.days[0].periods[0].start === "11:00" &&
          window.card._week.days[0].periods[0].end === "12:00",
      ),
      "Both ends could not be edited through an invalid intermediate state",
    );
    assert(
      await card.locator("#save-schedule").isEnabled(),
      "Corrected interval should become saveable",
    );
    await start.fill("25:00");
    await start.press("Tab");
    assert(
      (await start.inputValue()) === "25:00",
      "Invalid input was silently discarded",
    );
    assert(
      (await start.getAttribute("aria-invalid")) === "true",
      "Invalid time not flagged",
    );
    assert(
      await card.locator("#save-schedule").isDisabled(),
      "Invalid display value must block saving last valid model",
    );
    await page.evaluate(() => {
      window.hass.states[
        "climate.living_room_radiator"
      ].attributes.current_temperature = 20.1;
      window.card.hass = { ...window.hass };
    });
    assert(
      (await start.inputValue()) === "25:00",
      "A HA state update discarded the invalid draft",
    );
    assert(
      await start.evaluate((el) => el === window.originalTimeInput),
      "A HA state update recreated the time field",
    );
    await start.fill("11:30");
    await start.press("Tab");
    await page.evaluate(() => {
      window.hass.locale.time_format = "12";
      window.card.hass = { ...window.hass };
    });
    assert(
      (await card.locator(".time-meridiem").count()) === 4,
      "12-hour mode must have explicit AM/PM controls",
    );
    const startPeriod = card.locator(
      '[data-period="0"] [data-time-field="start"] select',
    );
    const endPeriod = card.locator(
      '[data-period="0"] [data-time-field="end"] select',
    );
    assert((await endPeriod.inputValue()) === "PM", "Noon must be PM, not AM");
    await start.fill("12:00");
    await startPeriod.selectOption("PM");
    await end.fill("12:30");
    await endPeriod.selectOption("PM");
    assert(
      await page.evaluate(
        () =>
          window.card._week.days[0].periods[0].start === "12:00" &&
          window.card._week.days[0].periods[0].end === "12:30",
      ),
      "Noon conversion failed",
    );
    await endPeriod.selectOption("AM");
    assert(
      await page.evaluate(
        () => window.card._week.days[0].periods[0].end === "00:30",
      ),
      "AM must convert to 00:30",
    );
    await end.fill("12:00");
    await end.press("Tab");
    assert(
      await page.evaluate(
        () => window.card._week.days[0].periods[0].end === "24:00",
      ),
      "Midnight end must convert to 24:00",
    );
    await end.fill("12:30");
    await endPeriod.selectOption("PM");
    await page.evaluate(() => {
      window.hass.locale.time_format = "24";
      window.card.hass = { ...window.hass };
    });
    assert(
      (await start.inputValue()) === "12:00" &&
        (await end.inputValue()) === "12:30",
      "Locale switch corrupted a valid time draft",
    );
    for (const width of [320, 430, 1280]) {
      await page.setViewportSize({ width, height: 1100 });
      assert(
        await card.evaluate(
          (el) =>
            el.shadowRoot.querySelector(".ha-demo").scrollWidth <=
            el.getBoundingClientRect().width + 1,
        ),
        "Overflow at " + width,
      );
    }

    await card.locator("#schedule-section>summary").click();
    const scheduleTitle = { en: "Schedule", ru: "Расписание", de: "Zeitplan" };
    for (const language of ["en", "ru", "de"]) {
      for (const width of [320, 430, 1280]) {
        await page.setViewportSize({ width, height: 1100 });
        await page.evaluate((language) => {
          window.hass.locale.language = language;
          window.card.hass = { ...window.hass };
        }, language);
        const layout = await card.evaluate((c) => {
          const el = (s) => c.shadowRoot.querySelector(s);
          const rect = (s) => el(s).getBoundingClientRect();
          return {
            aligned:
              Math.abs(
                rect(".room-temperature").top - rect(".target-temperature").top,
              ) < 1,
            statusBelowRoom:
              rect("#heating-status").top >= rect(".room-temperature").bottom,
            modeBelowTarget:
              rect(".mode-picker").top >= rect(".target-temperature").bottom &&
              rect(".mode-picker").left >= rect(".target-temperature").left,
            clipped: [".setpoint-stepper", ".mode-picker"].some(
              (s) => el(s).scrollWidth > el(s).clientWidth + 1,
            ),
            height: el(".control-panel").getBoundingClientRect().height,
            title: el('[data-i18n="schedule"]').textContent,
            // A select clips its text without overflowing, so compare its
            // width with the width its longest option needs.
            // The colour dot sits inside its menu, and a menu that wraps
            // below the times starts where the times start.
            misplacedDots: [...c.shadowRoot.querySelectorAll(".period")]
              .filter((row) => row.offsetParent)
              .filter((row) => {
                const box = (s) => row.querySelector(s).getBoundingClientRect();
                const dot = box(".temperature-dot");
                const select = box('[data-field="preset"]');
                const times = box(".period-times");
                const inside =
                  dot.left >= select.left &&
                  dot.right <= select.right &&
                  dot.top >= select.top &&
                  dot.bottom <= select.bottom;
                const wrapped = select.top >= times.bottom;
                return (
                  !inside || (wrapped && Math.abs(select.left - times.left) > 1)
                );
              })
              .map((row) => row.dataset.period),
            baseDot: (() => {
              const dot = el("#base-dot").getBoundingClientRect();
              const select = el("#base-temperature").getBoundingClientRect();
              return {
                inside:
                  dot.left >= select.left &&
                  dot.right <= select.right &&
                  dot.top >= select.top &&
                  dot.bottom <= select.bottom,
                colour:
                  getComputedStyle(el("#base-dot")).backgroundColor ===
                  getComputedStyle(el("#timeline")).backgroundColor,
                // Both temperature menus end at the same right edge.
                rightAligned: [
                  ...c.shadowRoot.querySelectorAll(
                    '.period [data-field="preset"]',
                  ),
                ]
                  .filter((menu) => menu.offsetParent)
                  .every(
                    (menu) =>
                      Math.abs(
                        menu.getBoundingClientRect().right - select.right,
                      ) <= 1,
                  ),
                textColour:
                  getComputedStyle(el("#base-temperature")).color ===
                  getComputedStyle(el('.period [data-field="preset"]')).color,
              };
            })(),
            // Chromium paints the native arrow 4px from the edge whatever the
            // padding, so every menu draws its own arrow with room around it.
            nativeArrows: [...c.shadowRoot.querySelectorAll("select")]
              .filter((select) => select.offsetParent)
              .filter((select) => {
                const style = getComputedStyle(select);
                return (
                  style.appearance !== "none" ||
                  !style.backgroundImage.includes("gradient") ||
                  parseFloat(style.paddingRight) < 28
                );
              })
              .map((select) => select.getAttribute("aria-label")),
            cutSelects: [
              ...c.shadowRoot.querySelectorAll("#schedule-section select"),
            ]
              .filter((select) => select.offsetParent)
              .filter((select) => {
                const width = select.getBoundingClientRect().width;
                select.style.cssText =
                  "width: max-content; max-width: none; flex: none";
                const needed = select.getBoundingClientRect().width;
                select.style.cssText = "";
                return width + 1 < needed;
              })
              .map((select) => select.getAttribute("aria-label")),
          };
        });
        assert(
          layout.aligned &&
            layout.statusBelowRoom &&
            layout.modeBelowTarget &&
            !layout.clipped &&
            layout.cutSelects.length === 0 &&
            layout.misplacedDots.length === 0 &&
            layout.baseDot.inside &&
            layout.baseDot.colour &&
            layout.baseDot.textColour &&
            layout.baseDot.rightAligned &&
            layout.nativeArrows.length === 0 &&
            layout.title === scheduleTitle[language] &&
            layout.height < 220,
          `Compact layout ${language}/${width}: ${JSON.stringify(layout)}`,
        );
      }
    }
    await page.evaluate(() => {
      window.hass.locale.language = "en";
      window.card.hass = { ...window.hass };
    });
    // Delayed device confirmations must not block or lose rapid button presses.
    await page.evaluate(() => {
      window.deviceWrites = [];
      window.hass.states["climate.living_room_radiator"].state = "auto";
      window.card._clock = () => ({ day: 0, minute: 12 * 60, second: 30 });
      window.hass.callService = async (domain, service, data) => {
        window.deviceWrites.push([domain, service, data]);
        await new Promise((resolve) => setTimeout(resolve, 250));
        const entity = window.hass.states[data.entity_id];
        if (domain === "number") {
          entity.state = String(data.value);
          if (
            data.entity_id.endsWith("temporary_mode_duration") &&
            data.value === 0
          )
            window.hass.states[
              "climate.living_room_radiator"
            ].attributes.temperature = 20;
        } else if (domain === "select") {
          entity.state = data.option;
          // A TRVZB only activates its timer when selected after its duration.
          if (
            data.entity_id.endsWith("temporary_mode") &&
            Number(
              window.hass.states[
                "number.living_room_radiator_temporary_mode_duration"
              ].state,
            ) > 0
          )
            window.hass.states[
              "climate.living_room_radiator"
            ].attributes.temperature = Number(
              window.hass.states[
                "number.living_room_radiator_timer_mode_target_temperature"
              ].state,
            );
        } else if (service === "set_hvac_mode") {
          entity.state = data.hvac_mode;
          if (data.hvac_mode === "auto") entity.attributes.temperature = 16;
        } else entity.attributes.temperature = data.temperature;
        window.card.hass = { ...window.hass };
      };
      window.card.hass = { ...window.hass };
    });
    await card.locator("#target-up").evaluate((button) => {
      for (let i = 0; i < 5; i++) button.click();
    });
    assert(
      (await card.locator("#target-temperature").innerText()).includes("22.5"),
      "Rapid presses must immediately accumulate",
    );
    assert(
      await card.locator("#target-up").isEnabled(),
      "Target controls must remain enabled during confirmation",
    );
    await page.waitForFunction(() => window.deviceWrites.length > 0);
    await card.locator("#target-up").evaluate((button) => {
      button.click();
      button.click();
    });
    assert(
      (await card.locator("#target-temperature").innerText()).includes("23.5"),
      "Presses during a slow command must accumulate",
    );
    await page.waitForFunction(() => window.card._targetQueue.pending === null);
    assert(
      await page.evaluate(
        () =>
          window.hass.states["climate.living_room_radiator"].state === "auto",
      ),
      "Auto must remain Auto",
    );
    assert(
      await page.evaluate(() =>
        window.deviceWrites.every(([domain]) => domain !== "climate"),
      ),
      "Auto adjustment must use native timer, never the manual setpoint",
    );
    assert(
      await page.evaluate(
        () =>
          window.hass.states[
            "number.living_room_radiator_timer_mode_target_temperature"
          ].state === "23.5",
      ),
      "Latest target must reach native timer",
    );
    assert(
      await page.evaluate(
        () =>
          window.hass.states[
            "number.living_room_radiator_temporary_mode_duration"
          ].state === "300",
      ),
      "Timer must end at next transition, rounded to device minute precision",
    );
    assert(
      (await card.locator("#target-temperature").innerText()).includes("23.5"),
      "Card must show confirmed timer temperature instead of climate schedule temperature",
    );
    await card.locator("#resume-schedule").click();
    await page.waitForFunction(() => !window.card._busy);
    assert(
      await page.evaluate(
        () =>
          window.card._reportedTarget() === 16 &&
          window.hass.states[
            "number.living_room_radiator_temporary_mode_duration"
          ].state === "0",
      ),
      "Resume must confirm both timer cancellation and restored schedule temperature",
    );
    await card.locator("#target-up").click();
    await page.waitForFunction(() => window.card._targetQueue.pending === null);
    await page.evaluate(() => {
      // The valve restores its schedule setpoint but retains timer configuration.
      window.hass.states[
        "climate.living_room_radiator"
      ].attributes.temperature = 16;
      window.card.hass = { ...window.hass };
    });
    assert(
      (await card.locator("#target-temperature").innerText()).includes("16"),
      "Expired timer must show the restored schedule setpoint",
    );
    assert(
      await card.locator("#resume-schedule").isHidden(),
      "Stored timer duration must not make expired override appear active",
    );
    await card.locator('[data-mode="heat"]').click();
    await page.waitForFunction(() => !window.card._busy);
    assert(
      await page.evaluate(
        () =>
          window.hass.states[
            "number.living_room_radiator_temporary_mode_duration"
          ].state === "0",
      ),
      "Manual must cancel native timer",
    );
    await card.locator("#target-down").evaluate((button) => button.click());
    await page.waitForFunction(() => window.card._targetQueue.pending === null);
    assert(
      await page.evaluate(
        () =>
          window.hass.states["climate.living_room_radiator"].attributes
            .temperature === 19.5,
      ),
      "Manual must use normal setpoint",
    );
    await page.evaluate(() => {
      window.hass.callService = async () => {
        throw Error("Simulated disconnect");
      };
      window.card.hass = { ...window.hass };
    });
    await card.locator("#target-up").click();
    await page.waitForFunction(() => window.card._targetQueue.pending === null);
    assert(
      (await card.locator("#target-temperature").innerText()).includes("19.5"),
      "Failed command must roll back optimistic value: " +
        (await card.locator("#target-temperature").innerText()),
    );
    assert(
      (await card.locator(".device-feedback").innerText()).includes(
        "Simulated disconnect",
      ),
      "Device failure must be visible",
    );

    // A second valve whose entity IDs come from Zigbee2MQTT's property names.
    await page.evaluate((states) => {
      window.deviceWrites = [];
      const card = document.createElement("trvzb-control-card");
      card.setConfig({
        type: "custom:trvzb-control-card",
        entity: "climate.bedroom_radiator",
        card_id: "bedroom",
        dashboard: "dashboard-temperature",
      });
      const hass = {
        states,
        connected: true,
        locale: { language: "en", time_format: "24" },
        user: { is_admin: true },
        config: { time_zone: "Europe/Prague" },
      };
      hass.callService = async (domain, service, data) => {
        window.deviceWrites.push([domain, service, data]);
        const entity = hass.states[data.entity_id];
        if (!entity) throw Error("Unknown entity " + data.entity_id);
        if (domain === "number") entity.state = String(data.value);
        else if (domain === "select") {
          entity.state = data.option;
          if (data.option === "timer")
            hass.states["climate.bedroom_radiator"].attributes.temperature =
              Number(
                hass.states["number.bedroom_radiator_timer_mode_target_temp"]
                  .state,
              );
        }
        card.hass = { ...hass };
      };
      hass.callWS = async () => {
        throw Error("Unexpected request");
      };
      hass.states["climate.bedroom_radiator"].state = "auto";
      document.body.append(card);
      card._clock = () => ({ day: 0, minute: 12 * 60, second: 30 });
      card.hass = hass;
      window.bedroom = card;
      window.bedroomHass = hass;
    }, propertyNamedStates());
    const bedroom = page.locator("trvzb-control-card").nth(1);
    await bedroom.locator("#target-up").click();
    await page.waitForFunction(
      () => window.bedroom._targetQueue.pending === null,
    );
    const timerWrites = await page.evaluate(() =>
      window.deviceWrites.map(
        ([domain, service, data]) => `${domain}.${service} ${data.entity_id}`,
      ),
    );
    assert(
      JSON.stringify(timerWrites) ===
        JSON.stringify([
          "number.set_value number.bedroom_radiator_timer_mode_target_temp",
          "number.set_value number.bedroom_radiator_temporary_mode_duration",
          "select.select_option select.bedroom_radiator_temporary_mode_select",
        ]),
      "Auto adjustment must use the property-named timer entities: " +
        JSON.stringify(timerWrites),
    );
    const sourceView = (state) =>
      page.evaluate((state) => {
        const hass = window.bedroomHass;
        hass.states["select.bedroom_radiator_temperature_sensor_select"].state =
          state;
        window.bedroom.hass = { ...hass };
        const root = window.bedroom.shadowRoot;
        return {
          summary: root.querySelector("#settings-summary").textContent,
          options: [...root.querySelectorAll("#temperature-source option")].map(
            (o) => `${o.textContent}${o.disabled ? " (disabled)" : ""}`,
          ),
          selected: root.querySelector("#temperature-source").value,
        };
      }, state);
    for (const [state, expected] of [
      [
        "remote_temperature",
        {
          summary: "External sensor",
          options: ["Built-in", "External"],
          selected: "remote_temperature",
        },
      ],
      [
        "local_temperature",
        {
          summary: "Built-in sensor",
          options: ["Built-in", "External"],
          selected: "local_temperature",
        },
      ],
      [
        "remote_source_offline",
        {
          summary: "External sensor offline",
          options: ["Built-in", "External", "External, offline (disabled)"],
          selected: "remote_source_offline",
        },
      ],
    ]) {
      const view = await sourceView(state);
      assert(
        JSON.stringify(view) === JSON.stringify(expected),
        `Temperature source ${state}: ${JSON.stringify(view)}`,
      );
    }

    // Temperatures read from the valve have no names: show each value once.
    const unnamed = await page.evaluate(() => {
      const hass = window.bedroomHass;
      hass.states["number.bedroom_radiator_temporary_mode_duration"].state =
        "0";
      hass.states["climate.bedroom_radiator"].attributes.temperature = 16;
      window.bedroom.hass = { ...hass };
      const root = window.bedroom.shadowRoot;
      root.querySelector("#schedule-section").open = true;
      return {
        next: root.querySelector("#next-event-label").textContent,
        options: [
          ...root.querySelectorAll('.period [data-field="preset"] option'),
        ].map((o) => o.textContent),
      };
    });
    assert(
      unnamed.next === "At 17:00 · 19 °C" &&
        unnamed.options.length > 0 &&
        unnamed.options.every((text) => /^\d+(\.\d)? °C$/.test(text)),
      "Unnamed temperatures must not repeat their value: " +
        JSON.stringify(unnamed),
    );
    const baseDot = await page.evaluate(() => {
      const root = window.bedroom.shadowRoot;
      const colour = (s) =>
        getComputedStyle(root.querySelector(s)).backgroundColor;
      const before = colour("#base-dot");
      const select = root.querySelector("#base-temperature");
      select.value = [...select.options].find((o) => !o.selected).value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return {
        before,
        after: colour("#base-dot"),
        timeline: colour("#timeline"),
      };
    });
    assert(
      baseDot.after !== baseDot.before && baseDot.after === baseDot.timeline,
      "The base temperature dot must follow the chosen temperature: " +
        JSON.stringify(baseDot),
    );

    assert(errors.length === 0, errors.join("\n"));
    console.log(
      "PASS: HTTP preset creation/persistence; 24h default for automatic English locale vs en-US browser; focus stability; two-ended edits; invalid-time retention/save blocking; 12h noon/midnight; format switching; English/Russian/German 320/430/1280 layout with uncut temperature menus; native timer Auto override; immediate rapid target presses with slow confirmations; Manual timer cancellation; failure rollback; Zigbee2MQTT property-named entities and temperature sources; unnamed temperatures shown once; zero real device writes and JS errors.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
