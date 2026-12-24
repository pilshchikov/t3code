import {
  CHATGPT_USAGE_URL,
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitAccount,
  type LimitPool,
  type LimitPoolMember,
  type LimitPoolWindow,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
  type ResetCreditChoice,
} from "@t3tools/shared/usageLimits";
import { T, useGT, useMessages, plural, part } from "gt-react";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  AlertTriangleIcon,
  ExternalLinkIcon,
  InfoIcon,
  TicketIcon,
  ChevronRightIcon,
} from "lucide-react";
import { createContext, Fragment, type ReactNode, use, useState, useMemo } from "react";
import { ensureLocalApi } from "../../localApi";
import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import {
  deriveProviderInstanceEntries,
  resolveProviderInstanceInitials,
  sortProviderInstanceEntries,
} from "../../providerInstances";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { Button } from "../ui/button";
import { OpenAI } from "../Icons";
import { Alert, AlertTitle } from "../ui/alert";
import {
  Popover,
  PopoverPopup,
  PopoverTrigger,
  PopoverCreateHandle as createSegmentPopoverHandle,
} from "../ui/popover";
import { ResetCreditDialog, barColor, useResetCredit } from "./UsageLimits";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  cursorUsageWindowDetails,
  formatResetsIn,
  resetCreditChoices,
} from "@t3tools/shared/usageLimitsCopy";

export function accountInitials(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local[0] ?? ""}${domain[0] ?? ""}`.toUpperCase() || "?";
}

function accountHue(email: string): number {
  let hash = 0;
  for (let index = 0; index < email.length; index += 1) {
    hash = (hash * 31 + email.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) % 360;
}

export function AccountChip({ email }: { readonly email: string }) {
  const hue = accountHue(email);
  const gt = useGT();
  return (
    <span
      role="img"
      aria-label={gt`Account ${{ initials: accountInitials(email) }}`}
      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-3xs leading-none font-semibold"
      style={{ backgroundColor: `oklch(0.85 0.08 ${hue})`, color: `oklch(0.35 0.1 ${hue})` }}
    >
      {accountInitials(email)}
    </span>
  );
}

type LimitPresentations = Parameters<typeof collectLimitAccounts>[0];

/** The model picker's initials for the instance that names this account. */
function pickerInitials(account: LimitAccount, presentations: LimitPresentations) {
  if (!account.namedBy) return undefined;
  const { environmentId, instanceId } = account.namedBy;
  const entries = sortProviderInstanceEntries(
    deriveProviderInstanceEntries(presentations.get(environmentId)?.serverConfig?.providers ?? []),
  );
  const entry = entries.find((candidate) => candidate.instanceId === instanceId);
  return entry && resolveProviderInstanceInitials(entry, entries);
}

function AccountAvatar({
  account,
  badgeText,
  className,
}: {
  readonly account: LimitAccount;
  readonly badgeText: string | undefined;
  readonly className?: string;
}) {
  if (account.redeem) {
    return (
      <ProviderInstanceIcon
        driverKind={account.driver}
        displayName={
          account.displayName ??
          providerClients.get(account.driver)?.label ??
          String(account.driver)
        }
        accentColor={account.accentColor}
        showBadge={Boolean(account.displayName)}
        badgeText={badgeText}
        indicatorBackground="var(--popover)"
        className={cn("size-5", className)}
        iconClassName="size-4 text-foreground/80"
      />
    );
  }
  return account.email ? <AccountChip email={account.email} /> : null;
}

function AccountName({
  account,
  className,
  color = account.accentColor,
}: {
  readonly account: LimitAccount;
  readonly className?: string;
  readonly color?: string;
}) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      {color ? (
        <span
          aria-hidden
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
      ) : null}
      {account.displayName ? (
        <span className="min-w-0 truncate">{account.displayName}</span>
      ) : account.email ? (
        <AccountChip email={account.email} />
      ) : (
        <span className="min-w-0 truncate">
          {providerClients.get(account.driver)?.label ?? String(account.driver)}
        </span>
      )}
    </span>
  );
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground tabular-nums">{children}</dd>
    </div>
  );
}

function SegmentPopover({
  account,
  badgeText,
  window,
  reset,
  now,
  redeem,
  onRedeem,
}: {
  readonly account: LimitAccount;
  readonly badgeText: string | undefined;
  readonly window: LimitPoolMember["window"];
  readonly reset: LimitPoolWindow["resets"][number] | undefined;
  readonly now: number;
  readonly redeem: ReturnType<typeof useResetCredit> | null;
  readonly onRedeem: (choice: ResetCreditChoice) => void;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  const m = useMessages();
  const remaining = remainingPercent(window);
  const displayed = usageLimitDisplayPercent(remaining, showUsed);
  const timeLeft = paceRemainingPercent(window, now);
  const resetsIn = formatResetsIn(window, now, m, "in");
  const where =
    account.environments.length > 0
      ? account.environments.map((environment) => environment.label).join(", ")
      : account.sourceLabel;
  const choices =
    redeem && account.redeem && account.limits.resetCredits?.availableCount
      ? resetCreditChoices(account.limits.resetCredits, account.redeem.input, now, true, m)
      : [];
  return (
    <div className="flex w-72 max-w-[calc(100vw-3rem)] flex-col gap-2.5 text-xs">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
          <AccountAvatar account={account} badgeText={badgeText} />
          <span dir="auto" className="truncate">
            {account.displayName ?? providerClients.get(account.driver)?.label ?? account.driver}
          </span>
        </span>
        {account.email ? (
          <RedactedSensitiveText
            value={account.email}
            ariaLabel={gt`Toggle account email visibility`}
            revealTooltip={gt`Click to reveal email`}
            hideTooltip={gt`Click to hide email`}
            className="w-fit"
          />
        ) : null}
      </div>
      <dl className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        {account.plan ? (
          <Row label={gt({ context: "subscription plan" })`Plan`}>{account.plan}</Row>
        ) : null}
        {where ? (
          <Row
            label={
              account.environments.length > 0
                ? gt`Signed in`
                : gt({ context: "signed in through a source" })`Via`
            }
          >
            {where}
          </Row>
        ) : null}
      </dl>
      <dl className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        <Row
          label={
            showUsed
              ? gt({ context: "consumed usage" })`Used`
              : gt({ context: "remaining usage" })`Left`
          }
        >
          {displayed}%
        </Row>
        {window.resetsAt ? (
          <Row label={gt({ context: "when the usage window resets" })`Resets`}>
            {formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m)}
            {resetsIn ? ` · ${resetsIn}` : ""}
          </Row>
        ) : null}
        {timeLeft !== null ? (
          <Row label={gt`Even pace`}>
            {showUsed
              ? gt`${{ elapsed: usageLimitDisplayPercent(timeLeft, true) }}% used by now`
              : gt`${{ timeLeft }}% left by now`}
          </Row>
        ) : null}
        {reset && reset.restoresPercent > 0 ? (
          <Row label={gt({ context: "a reset credit restores part of the pool" })`Restores`}>
            {gt`+${{ percent: reset.restoresPercent }}% of pool`}
          </Row>
        ) : null}
      </dl>
      {choices.length > 0 && redeem ? (
        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5 text-muted-foreground">
          {choices.map((choice) => (
            <span key={choice.key} className="flex items-center gap-3">
              <span className="tabular-nums">{choice.summary}</span>
              {choice.availableCount > 0 ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={redeem.busy || !redeem.canManageProviders}
                  className="ms-auto"
                  onClick={() => onRedeem(choice)}
                >
                  {redeem.busy ? gt`Using…` : choice.actionLabel}
                </Button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every segment on the page shares one popover, so hovering or clicking another
 * segment moves it instead of opening a second one. The payload is the segment
 * it currently describes.
 */
type SegmentPayload = Omit<Parameters<typeof SegmentPopover>[0], "now" | "onRedeem" | "badgeText">;
const SegmentPopoverContext = createContext<ReturnType<
  typeof createSegmentPopoverHandle<SegmentPayload>
> | null>(null);

function ActiveSegmentPopover({
  handle,
  payload,
  presentations,
  now,
}: {
  readonly handle: ReturnType<typeof createSegmentPopoverHandle<SegmentPayload>>;
  readonly payload: SegmentPayload;
  readonly presentations: LimitPresentations;
  readonly now: number;
}) {
  return (
    <PopoverPopup side="top" sideOffset={6}>
      <SegmentPopover
        {...payload}
        badgeText={pickerInitials(payload.account, presentations)}
        now={now}
        onRedeem={(choice) => {
          handle.close();
          payload.redeem?.confirm(choice);
        }}
      />
    </PopoverPopup>
  );
}

function limitTone(remaining: number): string {
  if (remaining === 0) return "text-destructive-foreground";
  return remaining <= 20 ? "text-warning-foreground" : "text-foreground";
}

function ResetCredits({ count }: { readonly count: number }) {
  const gt = useGT();
  if (count <= 0) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-foreground tabular-nums">
      <TicketIcon className="size-3" aria-hidden />
      <span aria-hidden>{count}</span>
      <span className="sr-only">
        {gt`${plural(
          { count },
          {
            one: part`${{ count }} reset credit banked`,
            other: part`${{ count }} reset credits banked`,
          },
        )}`}
      </span>
    </span>
  );
}

/** The tick marks the even-pace point: a fill short of it is burning faster than the window refills. */
function StripMeter({
  window,
  color,
  now,
  showUsed,
}: {
  readonly window: LimitPoolMember["window"];
  readonly color: string;
  readonly now: number;
  readonly showUsed: boolean;
}) {
  const displayed = usageLimitDisplayPercent(remainingPercent(window), showUsed);
  const timeLeft = paceRemainingPercent(window, now);
  return (
    <span aria-hidden className="relative h-1.5 min-w-0 rounded-full bg-foreground/10">
      <span
        className="absolute inset-y-0 left-0 rounded-full"
        style={{ width: `${displayed}%`, backgroundColor: color }}
      />
      {timeLeft !== null ? (
        <span
          className="absolute -inset-y-px w-0.5 -translate-x-1/2 rounded-full bg-foreground/60"
          style={{ left: `${usageLimitDisplayPercent(timeLeft, showUsed)}%` }}
        />
      ) : null}
    </span>
  );
}

const STRIP_LINE_GRID =
  "grid w-full grid-cols-[minmax(5.5rem,11rem)_minmax(0,1fr)_2.75rem_minmax(4rem,auto)] items-center gap-3 rounded-md px-2 py-1 text-xs";

function StripLine({
  account,
  window,
  reset,
  redeem,
  label,
  color,
  now,
}: SegmentPayload & {
  readonly label: string;
  readonly color: string;
  readonly now: number;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const popover = use(SegmentPopoverContext) ?? undefined;
  const m = useMessages();
  const gt = useGT();
  const remaining = remainingPercent(window);
  const displayed = usageLimitDisplayPercent(remaining, showUsed);
  const resetsIn = formatResetsIn(window, now, m, "in");
  const timeLeft = paceRemainingPercent(window, now);
  const name =
    account.displayName ?? (account.email ? accountInitials(account.email) : account.driver);
  const ariaLabel = [
    showUsed
      ? gt`${{ name }}: ${{ used: displayed }}% used`
      : gt`${{ name }}: ${{ remaining }}% left`,
    label,
    resetsIn,
    timeLeft === null ? null : gt`${{ timeLeft }}% of the window left`,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <PopoverTrigger
      handle={popover}
      payload={{ account, window, reset, redeem }}
      openOnHover
      render={
        <button
          type="button"
          aria-label={ariaLabel}
          className={cn(
            STRIP_LINE_GRID,
            "cursor-pointer text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[popup-open]:bg-accent",
          )}
        />
      }
    >
      <span className="truncate text-muted-foreground">{label}</span>
      <StripMeter window={window} color={color} now={now} showUsed={showUsed} />
      <span className={cn("text-end font-semibold tabular-nums", limitTone(remaining))}>
        {displayed}%
      </span>
      <span className="truncate text-end text-2xs text-muted-foreground tabular-nums">
        {resetsIn ?? ""}
      </span>
    </PopoverTrigger>
  );
}

interface StripAccountProps {
  readonly pool: LimitPool;
  readonly account: LimitAccount;
  readonly windows: readonly LimitPoolWindow[];
  readonly showName: boolean;
  readonly color: string;
  readonly now: number;
}

/**
 * The confirm is a sibling of the popover, not a child: dialogs stack under
 * popovers, and the popover closes as the confirm opens.
 */
function StripAccount(props: StripAccountProps) {
  return props.account.redeem ? (
    <RedeemableStripAccount redeemAt={props.account.redeem} {...props} />
  ) : (
    <StripAccountLines redeem={null} {...props} />
  );
}

function RedeemableStripAccount({
  redeemAt,
  ...props
}: StripAccountProps & { readonly redeemAt: NonNullable<LimitAccount["redeem"]> }) {
  const redeem = useResetCredit(redeemAt.environmentId);
  const gt = useGT();
  return (
    <>
      <StripAccountLines redeem={redeem} {...props} />
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
      {/* The popover closed before the confirm, so progress and the outcome need a home outside it. */}
      {redeem.busy || redeem.status ? (
        <span role="status" className="px-2 text-xs text-muted-foreground">
          <AccountName account={props.account} className="font-medium text-foreground" />{" "}
          {redeem.busy ? gt`Using reset credit…` : redeem.status}
        </span>
      ) : null}
    </>
  );
}

function StripAccountLines({
  pool,
  account,
  windows,
  showName,
  color,
  now,
  redeem,
}: StripAccountProps & { readonly redeem: ReturnType<typeof useResetCredit> | null }) {
  const m = useMessages();
  const gt = useGT();
  return (
    <div className="flex flex-col">
      {showName ? (
        <div className="flex items-center gap-2 px-2 pt-1.5 pb-0.5 text-xs">
          <AccountName account={account} color={color} className="font-medium text-foreground" />
          <ResetCredits count={account.limits.resetCredits?.availableCount ?? 0} />
        </div>
      ) : null}
      {windows.map((poolWindow) => {
        const label =
          (pool.driver === "cursor"
            ? cursorUsageWindowDetails(poolWindow.id, pool, m)?.label
            : undefined) ?? poolWindow.label;
        const member = poolWindow.members.find((entry) => entry.account.key === account.key);
        if (member) {
          return (
            <StripLine
              key={`${poolWindow.kind}:${poolWindow.id}`}
              account={account}
              window={member.window}
              reset={poolWindow.resets.find((entry) => entry.member.account.key === account.key)}
              redeem={redeem}
              label={label}
              color={color}
              now={now}
            />
          );
        }
        return poolWindow.kind === "monthly" && account.limits.zeroSpendCap ? (
          <div key={`${poolWindow.kind}:${poolWindow.id}`} className={STRIP_LINE_GRID}>
            <span className="truncate text-muted-foreground">{label}</span>
            <span className="col-span-3 text-muted-foreground">{gt`$0 cap`}</span>
          </div>
        ) : null;
      })}
    </div>
  );
}

function TightestPill({ account, windows, showName, color, now }: Omit<StripAccountProps, "pool">) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const m = useMessages();
  const tightest = windows
    .flatMap((poolWindow) => {
      const member = poolWindow.members.find((entry) => entry.account.key === account.key);
      return member ? [{ label: poolWindow.label, window: member.window }] : [];
    })
    .reduce<{ label: string; window: LimitPoolMember["window"] } | null>(
      (lowest, entry) =>
        lowest === null || remainingPercent(entry.window) < remainingPercent(lowest.window)
          ? entry
          : lowest,
      null,
    );
  const credits = account.limits.resetCredits?.availableCount ?? 0;
  if (tightest === null && credits === 0) return null;
  const remaining = tightest ? remainingPercent(tightest.window) : null;
  const displayed = remaining === null ? null : usageLimitDisplayPercent(remaining, showUsed);
  const resetsIn = tightest ? formatResetsIn(tightest.window, now, m, "in") : null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-border py-0.5 ps-0.5 pe-2 text-xs whitespace-nowrap">
      {remaining !== null ? (
        <span
          aria-hidden
          className="relative h-3.5 w-7 shrink-0 overflow-hidden rounded-full bg-foreground/10"
        >
          <span
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: `${displayed}%`, backgroundColor: color }}
          />
        </span>
      ) : null}
      {showName ? (
        <AccountName account={account} color={color} className="font-medium text-foreground" />
      ) : null}
      {remaining !== null ? (
        <span className={cn("font-semibold tabular-nums", limitTone(remaining))}>{displayed}%</span>
      ) : null}
      {tightest ? (
        <span className="min-w-0 truncate text-2xs text-muted-foreground tabular-nums">
          {[tightest.label, resetsIn].filter(Boolean).join(" · ")}
        </span>
      ) : null}
      <ResetCredits count={credits} />
    </span>
  );
}

type ExternalUsageLink = ReturnType<typeof collectExternalUsageLinks>[number];

function ExternalUsageMessage({ link }: { readonly link: ExternalUsageLink }) {
  return link.url === CHATGPT_USAGE_URL ? (
    <T>
      T3 Code cannot show limits for ChatGPT connections. View your usage in ChatGPT, or use a Codex
      CLI subscription login to see limits here.
    </T>
  ) : (
    (link.message ?? null)
  );
}

function ManageUsageButton({ link }: { readonly link: ExternalUsageLink }) {
  const gt = useGT();
  return (
    <Button
      variant="ghost-muted"
      size="xs"
      onClick={() => void ensureLocalApi().shell.openExternal(link.url)}
    >
      {gt`Manage usage`}
      <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
    </Button>
  );
}

function ExternalUsageInfo({ link }: { readonly link: ExternalUsageLink }) {
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        render={<Button size="icon-micro" variant="ghost-muted" aria-label={link.label} />}
      >
        <InfoIcon className="size-3.5" />
      </PopoverTrigger>
      <PopoverPopup
        side="bottom"
        align="start"
        width="md"
        padding="compact"
        aria-label={link.label}
      >
        <div className="flex flex-col items-start gap-1.5 text-xs">
          <p className="text-foreground">
            <ExternalUsageMessage link={link} />
          </p>
          <p className="break-words text-muted-foreground">{link.accounts.join(", ")}</p>
          <span className="-ms-2">
            <ManageUsageButton link={link} />
          </span>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function PoolStrip({
  pool,
  now,
  links,
}: {
  readonly pool: LimitPool;
  readonly now: number;
  readonly links: readonly ExternalUsageLink[];
}) {
  const [open, setOpen] = useState(true);
  const providerColor = barColor(pool.driver);
  const label = providerClients.get(pool.driver)?.label ?? String(pool.driver);
  const windows = displayLimitWindows(pool);
  const showNames = pool.accounts.length > 1;
  const accountColor = (account: LimitAccount) =>
    normalizeProviderAccentColor(account.accentColor) ?? providerColor;
  return (
    <section className="flex flex-col">
      <div className="flex items-start gap-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md px-2 py-1.5 text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className="flex w-36 shrink-0 items-center gap-2 text-sm font-medium text-foreground">
            <ChevronRightIcon
              aria-hidden
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform",
                open && "rotate-90",
              )}
            />
            <ProviderInstanceIcon
              driverKind={pool.driver}
              displayName={label}
              indicatorBackground="var(--background)"
              className="size-5"
              iconClassName="size-4 text-foreground/80"
            />
            <span className="truncate">{label}</span>
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {pool.accounts.map((account) => (
              <TightestPill
                key={account.key}
                account={account}
                windows={windows}
                showName={showNames}
                color={accountColor(account)}
                now={now}
              />
            ))}
          </span>
        </button>
        {links.length > 0 ? (
          <span className="flex shrink-0 items-center py-1.5">
            {links.map((link) => (
              <ExternalUsageInfo key={`${link.driver}:${link.url}`} link={link} />
            ))}
          </span>
        ) : null}
      </div>
      {open ? (
        <div className="flex flex-col gap-1 ps-6">
          {pool.accounts.map((account) => (
            <StripAccount
              key={account.key}
              pool={pool}
              account={account}
              windows={windows}
              showName={showNames}
              color={accountColor(account)}
              now={now}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function UsageLimitsPooled({
  presentations,
  now,
}: {
  readonly presentations: LimitPresentations;
  readonly now: number;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const segmentTriggerKey = JSON.stringify(
    pools.flatMap((pool) =>
      displayLimitWindows(pool).flatMap((window) =>
        window.members.map((member) => [
          member.account.key,
          member.window.kind,
          member.window.id,
          Boolean(member.account.redeem),
        ]),
      ),
    ),
  );
  // Replacing triggers must reset Base UI's active payload without remounting redemption feedback.
  const segmentPopover = useMemo(
    () => ({ key: segmentTriggerKey, handle: createSegmentPopoverHandle<SegmentPayload>() }),
    [segmentTriggerKey],
  );
  const quotaSources = collectHttpQuotaSources(presentations);
  const notices = collectLimitNotices(presentations, m);
  const externalLinks = collectExternalUsageLinks(presentations, m);
  const unplacedLinks = externalLinks.filter(
    (link) => !pools.some((pool) => pool.driver === link.driver),
  );
  return (
    <div className="flex flex-col gap-3">
      {pools.length === 0 &&
      notices.length === 0 &&
      externalLinks.length === 0 &&
      quotaSources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No provider on the selected environments reports subscription limits.</T>
        </p>
      ) : null}
      <SegmentPopoverContext value={segmentPopover.handle}>
        {pools.map((pool) => (
          <Fragment key={pool.driver}>
            <PoolStrip
              pool={pool}
              now={now}
              links={externalLinks.filter((link) => link.driver === pool.driver)}
            />
          </Fragment>
        ))}
      </SegmentPopoverContext>
      <Popover key={segmentPopover.key} handle={segmentPopover.handle}>
        {({ payload }) =>
          payload ? (
            <ActiveSegmentPopover
              handle={segmentPopover.handle}
              payload={payload}
              presentations={presentations}
              now={now}
            />
          ) : null
        }
      </Popover>
      {quotaSources.map((source) => (
        <section key={source.key} className="space-y-3 rounded-xl border p-4">
          <h2 className="text-sm font-medium">{source.label}</h2>
          {source.quotaAccounts?.map((account) => (
            <div key={account.id} className="space-y-1">
              <h3 className="text-sm font-medium">{account.label}</h3>
              {account.windows.map((window) => {
                const remaining = remainingPercent(window);
                const reset = formatResetsIn(window, now, m);
                return (
                  <div
                    key={window.id}
                    className="flex justify-between gap-3 text-sm text-muted-foreground"
                  >
                    <span>{window.label}</span>
                    <span>
                      {showUsed
                        ? gt`${{ used: usageLimitDisplayPercent(remaining, true) }}% used`
                        : gt`${{ remaining }}% left`}
                      {reset ? ` · ${reset}` : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </section>
      ))}
      {unplacedLinks.map((link) => (
        <section
          key={`${link.driver}:${link.url}`}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {link.url === CHATGPT_USAGE_URL ? (
              <OpenAI className="size-5 shrink-0" aria-hidden="true" />
            ) : null}
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm font-medium">{link.label}</h2>
              <p className="text-xs break-words text-muted-foreground">
                {link.accounts.join(", ")}
              </p>
              <p className="max-w-xl text-xs text-muted-foreground empty:hidden">
                <ExternalUsageMessage link={link} />
              </p>
            </div>
          </div>
          <ManageUsageButton link={link} />
        </section>
      ))}
      <LimitNotices notices={notices} />
    </div>
  );
}

function LimitNotices({ notices }: { readonly notices: readonly string[] }) {
  if (notices.length === 0) return null;
  return (
    <Alert variant="warning" controlAlignment="first-line">
      <AlertTriangleIcon />
      {notices.map((notice) => (
        <AlertTitle key={notice} className="break-words">
          {notice}
        </AlertTitle>
      ))}
    </Alert>
  );
}
