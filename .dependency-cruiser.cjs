const {
  createDepcruiseConfig,
  DEFAULT_ORPHAN_EXCLUSIONS,
} = require("@apadgett/standards/depcruise");

const config = createDepcruiseConfig({
  layers: [
    {
      name: "lib-types-is-leaf",
      from: "^src/lib/types/",
      cannotImport: ["^src/(?!lib/types/)"],
      comment:
        "Leaf domain and DTO types under src/lib/types/ must not import from higher layers.",
    },
    {
      name: "lib-is-foundation",
      from: "^src/lib/",
      cannotImport: ["^src/(?:components|services|providers|app|server)/"],
      comment:
        "Foundation helpers under src/lib/ must not import upward from components, services, providers, routes, or server.",
    },
    {
      name: "domain-services-are-pure",
      from: "^src/services/domain/",
      cannotImport: [
        "^src/(?:providers|services/application|components|app|server)/",
      ],
      comment:
        "Pure domain logic under src/services/domain/ must stay free of provider I/O, application orchestration, UI, and HTTP layers.",
    },
    {
      name: "providers-no-upward-coupling",
      from: "^src/providers/",
      cannotImport: ["^src/(?:services/application|components|app|server)/"],
      comment:
        "External API adapters under src/providers/ must not depend on application orchestration, UI components, or HTTP routes.",
    },
    {
      name: "application-services-no-ui-or-http",
      from: "^src/services/application/",
      cannotImport: ["^src/(?:components|app|server)/"],
      comment:
        "Application orchestration under src/services/application/ must not depend on UI components or HTTP adapters.",
    },
    {
      name: "components-no-server-or-providers",
      from: "^src/components/",
      cannotImport: ["^src/(?:providers|services/application|app|server)/"],
      comment:
        "UI components must talk to pure domain helpers and leaf types, never external providers or server/application layers.",
    },
    {
      name: "http-server-no-ui-components",
      from: "^src/(?:app|server)/",
      cannotImport: ["^src/components/"],
      comment: "HTTP route handlers and server adapters must not import Solid UI components.",
    },
  ],
});

// Exclude dual runtime server entrypoints (Cloudflare Worker + Node Docker server) from orphan warnings
const orphanRule = config.forbidden.find((r) => r.name === "no-orphans");
if (orphanRule && orphanRule.from) {
  orphanRule.from.pathNot = [
    ...DEFAULT_ORPHAN_EXCLUSIONS,
    "^src/server/(?:worker|node)\\.ts$",
  ];
}

module.exports = config;
