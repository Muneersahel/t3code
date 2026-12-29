import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import { GaugeIcon, XIcon } from "lucide-react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { useServerConfigs } from "../../state/entities";
import { useEnvironmentProviders } from "../../state/environments";
import { cn } from "../../lib/utils";
import { limitResetsAt, lowLimits } from "../chat/ThreadDetailsUsage.logic";
import { openUsageLimits } from "../chat/ThreadDetailsUsage";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const DAY_MS = 24 * 60 * 60 * 1000;
const HiddenLimits = Schema.Record(Schema.String, Schema.Number);

/**
 * The tightest limit that is nearly used up. It reads the figures the server already sent.
 * Adapted from refurnish by maria-rcks (MIT).
 */
export function SidebarUsageLimitWarning() {
  const gt = useGT();
  const m = useMessages();
  const configs = useServerConfigs();
  const providersByEnvironment = useEnvironmentProviders();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const [hiddenUntil, setHiddenUntil] = useLocalStorage(
    "t3code:sidebar:hidden-usage-limits",
    {},
    HiddenLimits,
  );
  const low = lowLimits(
    [...providersByEnvironment].map(([environmentId, providers]) => ({
      providers,
      sources: configs.get(environmentId)?.usageLimitSources ?? [],
    })),
    now,
    showUsed,
  ).find(({ key }) => !((hiddenUntil[key] ?? 0) > now));
  if (low === undefined) return null;
  const { key, provider, reading } = low;
  const name =
    provider.displayName?.trim() || providerClients.get(provider.driver)?.label || provider.driver;
  const resetsAt = limitResetsAt(reading, now);
  const limit = `${name} ${reading.window.label}`;
  const value = showUsed
    ? gt`${{ used: reading.displayed }}% used`
    : gt`${{ left: reading.left }}% left`;
  const title = reading.left <= 0 ? gt`${{ limit }} is used up` : gt`${{ limit }} is running low`;
  const detail =
    resetsAt === null
      ? value
      : gt`${{ value }}, resets in ${{ duration: formatDuration(resetsAt - now, m) }}`;
  return (
    <div className="group/usage-limit relative">
      <Link
        to="/usage"
        onClick={openUsageLimits}
        className="flex items-center gap-2.5 rounded-md py-1.5 pr-8 pl-2.5 outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <GaugeIcon
          aria-hidden
          className={cn(
            "size-4 shrink-0",
            reading.left <= 0 ? "text-error-foreground" : "text-warning-foreground",
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-sidebar-foreground">{title}</span>
          <span className="block truncate text-xs text-secondary-label tabular-nums">{detail}</span>
        </span>
      </Link>
      <span className="absolute inset-y-0 right-1.5 flex items-center opacity-0 group-hover/usage-limit:opacity-100 has-[:focus-visible]:opacity-100 pointer-coarse:opacity-100">
        <SharedTooltipTrigger
          label={gt`Hide until it resets`}
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Hide until it resets`}
              onClick={() =>
                setHiddenUntil((current) => ({
                  ...Object.fromEntries(Object.entries(current).filter(([, until]) => until > now)),
                  [key]: resetsAt ?? now + DAY_MS,
                }))
              }
            />
          }
        >
          <XIcon />
        </SharedTooltipTrigger>
      </span>
    </div>
  );
}
