import { render } from "../../../test/render";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { StatBlock } from "./DiagnosticsSettings";
import { TelemetryExportSettings } from "./TelemetryExportSettings";

it("explains the disabled exporter without offering collector settings", async () => {
  await using screen = await render(<TelemetryExportSettings />);
  expect(screen.container.textContent).toContain(
    "External telemetry exports are disabled in this fork.",
  );
  expect(screen.container.querySelector("input, button[type=submit]")).toBeNull();
});

it("names diagnostics stat details buttons in the selected language", async () => {
  await using _screen = await render(
    <StatBlock label="Arbeitsspeicher" value="1 GB" tooltip="Gesamter Arbeitsspeicher" />,
    { locale: "de" },
  );

  await expect
    .element(page.getByRole("button", { name: /Arbeitsspeicher/ }))
    .toHaveAccessibleName("Details zu Arbeitsspeicher");
});
