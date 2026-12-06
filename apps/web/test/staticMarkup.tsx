import { GTProvider } from "gt-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { initializeI18n } from "../src/i18n/initializeI18n";
import { DEFAULT_LOCALE } from "../src/i18n/locales";

initializeI18n();

// Passing the catalog makes GT render synchronously; without it the provider renders nothing.
export function renderStaticMarkup(node: ReactNode): string {
  return renderToStaticMarkup(
    <GTProvider locale={DEFAULT_LOCALE} translations={{}}>
      {node}
    </GTProvider>,
  );
}
