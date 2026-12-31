import { publicImage } from "./Forms/graphicReadiness";
import SearchableSelect from "../../components/SearchableSelect.jsx";
import "./GraphicsWorkspace.css";
import "./RankBWorkspace.css";
import { useId, useState, useCallback, useRef, useImperativeHandle, useLayoutEffect } from "react";
import {
  TrashBin,
  ChevronDown,
  ChevronLeft, ChevronRight,
  CirclePlus,
} from "@gravity-ui/icons";
import ImageUploadInput from "../../Utils/Imageuploadinput";
import VideoUploadInput from "../../Utils/VideoUploadInput";
import { useAdminDeleteGuard } from "../../Utils/AdminDeleteGuard";
import {
  POSITION_OPTIONS,
  emptyGraphicsLink,
  getFilterOptions,
  isRankPromotionType,
} from "./Constant";
import { getGraphicsStableKey } from "./qualityUtils";
import { groupRankGraphics, rankMediaLabel } from "./rankGraphicGroups.js";

// ── Style constants ───────────────────────────────────────────────────────────
export const selectCls =
  "w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 text-gray-800 dark:text-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400/40 focus:border-violet-400 transition-all appearance-none cursor-pointer";
export const inputCls =
  "w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 text-gray-800 dark:text-gray-200 placeholder-gray-400 dark:placeholder-gray-600 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400/40 focus:border-violet-400 transition-all";

export function FieldLabel({ children, required }) {
  return (
    <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
      {children} {required && <span className="text-red-400">*</span>}
    </label>
  );
}

function ZipFileHint({ name }) {
  return <code className="text-xs font-medium text-violet-700 dark:text-violet-300">{name}</code>;
}

// ── Condition helpers — mirrors old GraphicsLinkSingle logic exactly ──────────
// selType === 'Achievements' || 'Achievements-B'  →  show nameImageUrl
const isAchievement = (t) =>
  t === "Achievements" || t === "Achievements_B" ;
const isIncome = (t) => t === "Income";

// hide bannerId for these types
const HIDE_BANNER = [
  "Festival",
  "Today_Trending",
  "ThankYou_Banner_B",
  "ThankYou_Banner",
  "Meeting",
];
const showBannerId = (t) => !HIDE_BANNER.includes(t);

// Keep the original placement visibility rule.
const showPosition = (t) => ![""].includes(t);

// Filter options change for Meeting
const isMeeting = (t) => t === "Meeting";
const isMeetingType = (t) => t === "Meeting" || t === "General_Meeting";

// ── Small preview tile ────────────────────────────────────────────────────────
function PreviewTile({ src, label }) {
  const [ok, setOk] = useState(false);
  if (!src?.trim()) return null;
  return (
    <div className="flex flex-col items-center gap-1">
      <div data-design-preview="" className="relative w-16 h-16 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 overflow-hidden flex items-center justify-center">
        <img
          key={src}
          src={src}
          alt={label}
          onLoad={() => setOk(true)}
          onError={() => setOk(false)}
          className={`w-full h-full object-contain transition-opacity duration-200 ${ok ? "opacity-100" : "opacity-0"}`}
        />
        {!ok && (
          <span className="w-4 h-4 border-2 border-violet-300 border-t-violet-500 rounded-full animate-spin" />
        )}
      </div>
      <p className="text-[10px] text-gray-400 text-center leading-tight max-w-[64px] truncate">
        {label}
      </p>
    </div>
  );
}

// Template media keeps the same logical folder names, now namespaced by template id in R2:
// templates/meeting-badge-image
// templates/profile-mute-footer
// templates/trip-batch-image
// templates/trip-detail-image
// Graphics Link previews remain visible. The separate template showcase stays editable.
const GRAPHIC_SHOWCASE_UPLOADS = false;
function GraphicShowcase({ label, ...props }) {
  const locked = !GRAPHIC_SHOWCASE_UPLOADS;
  // The upload component's clear button and native file input also need a disabled fieldset.
  const block = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <fieldset disabled={locked} className="min-w-0 space-y-1.5"
      onChangeCapture={locked ? block : undefined}
      onDragOverCapture={locked ? block : undefined}
      onDropCapture={locked ? block : undefined}>
      <legend className="mb-1.5 w-full">
        <span className="flex flex-wrap items-center justify-between gap-1 text-sm font-medium text-gray-700 dark:text-gray-300">
          {label}
          {locked && <span className="rounded-md bg-gray-100 px-2 py-1 text-[11px] text-gray-600 dark:bg-gray-800 dark:text-gray-300">
            Upload off
          </span>}
        </span>
      </legend>
      <div className={locked ? "[&_input]:min-w-0 [&_button]:flex-none! [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-50 [&_button.w-full]:hidden" : ""}>
        <ImageUploadInput {...props} disabled={locked}
          placeholder={locked ? "No showcase image" : props.placeholder} />
      </div>
    </fieldset>
  );
}

// Committing a URL on blur can remove the warning above this card. Keep the
// pointer target still until click, then focus it to commit any pending URL.
function deferUrlBlur(event) {
  if (event.button === 0 && document.activeElement?.type === "url") event.preventDefault();
}

function PlacementSwitch({ position, busy, onSelect }) {
  const current = String(position || "left").toLowerCase();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 px-4 py-2.5 dark:border-gray-700">
      <span className="text-sm font-medium text-gray-700 dark:text-gray-200">Image Placement</span>
      <div role="group" aria-label="Image Placement"
        className="inline-flex rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-700 dark:bg-gray-900">
        {POSITION_OPTIONS.map(({ value, name }) => (
          <button key={value} type="button" disabled={busy} aria-pressed={current === value}
            onMouseDown={deferUrlBlur}
            onClick={event => {
              event.currentTarget.focus({ preventScroll: true });
              if (current !== value) onSelect(value);
            }}
            className={`inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 disabled:cursor-not-allowed disabled:opacity-60 ${current === value
              ? "bg-violet-600 text-white shadow-sm"
              : "text-gray-600 hover:bg-violet-50 dark:text-gray-300 dark:hover:bg-gray-800"}`}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none">
              <rect x="1.5" y="2.5" width="15" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.4"/>
              <rect x={value === "left" ? 4 : 9} y="5" width="5" height="8" rx="1" fill="currentColor"/>
            </svg>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Single row (accordion) ────────────────────────────────────────────────────
export function GraphicsLinkRow({
  item,
  idx,
  onChange,
  onRemove,
  trackUpload,
  busy,
  selType,
  hasIssue,
  pairedMedia,
  storageBasePath = "templates",
  uploadProvider = "firebase",
}) {

  const bodyId = useId();
  const [expanded, setExpanded] = useState(true);
  const isRankB = selType === "Rank_Promotion_B";
  const [format, setFormat] = useState("square");
  const savedInk = String(item.rankBFooterColor ?? "").trim().toLowerCase();
  const footerColor = /^(black|#000|#000000)$/.test(savedInk) ? "black" :
    /^(white|#fff|#ffffff)$/.test(savedInk) ? "white" : null;
  const supportsReel = isRankB || selType === "Rank_Promotion";
  const showReel = supportsReel && format === "reel";
  const { requestDelete, DeleteAuthModal, BlockedToast } = useAdminDeleteGuard();

  const update = useCallback(
    (field, val) => onChange(item._key, field, val),
    [item._key, onChange],
  );

  // ── Derived from selType ──────────────────────────────────────────────────
  const canShowNameImage = isAchievement(selType) || isIncome(selType);
  const canShowRankNameImage = isRankPromotionType(selType);
  const canShowProfileMuteImages = isRankPromotionType(selType);
  const canShowMeetingBadgeImage = isMeetingType(selType);
  const canShowBannerId = showBannerId(selType);
  const canShowPosition = showPosition(selType);
  const filterOptions = getFilterOptions(selType);
  const toggleFields = (event) => {
    event.currentTarget.focus({ preventScroll: true });
    // Keep incomplete URLs visible for the browser's validation message.
    const bad = expanded && document.getElementById(bodyId)?.querySelector("input:invalid");
    if (bad) return bad.reportValidity();
    setExpanded(open => !open);
  };

  const nameImageLabel = isAchievement(selType)
    ? "Badge / Graphics For Achievement"
    : isIncome(selType)
      ? "Proof Frame for Income"
      : `${selType || "Type"} Graphic`;
  const bannerLabel = canShowRankNameImage
    ? "This Week Income Badge Image"
    : isAchievement(selType)
    ? "Add Frame For Middle Image"
    : isIncome(selType)
      ? "Add Badge Photo for Income"
      : "Add Badge For Image";
  return (
    <div className={`rounded-xl overflow-hidden ${hasIssue ? "border-2 border-red-400 dark:border-red-500" : "border border-gray-200 dark:border-gray-700"}`}>
      {/* Header */}
      <div
        className={`flex items-center gap-2 px-4 py-3 select-none ${hasIssue ? "bg-red-50 dark:bg-red-500/10" : "bg-gray-50 dark:bg-gray-800/60"}`}

      >
        <span className={`min-w-[22px] h-6 rounded-md text-[10px] font-bold flex items-center justify-center flex-shrink-0 ${hasIssue ? "bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400" : "bg-violet-50 dark:bg-violet-500/10 text-violet-600 dark:text-violet-400"}`}>
          {idx + 1}
        </span>
        <span className="min-w-0 flex-1 text-sm font-medium text-gray-700 dark:text-gray-300">
          {rankMediaLabel(item, selType) || `Graphics Link ${idx + 1}`}
        </span>
        {hasIssue && (
          <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400 text-[10px] font-bold flex-shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
            Graphics Problem
          </span>
        )}
        {item.Filter !== undefined && item.Filter !== "" && (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400">
            {filterOptions.find((opt) => opt.value === item.Filter)?.name ||
              item.Filter}
          </span>
        )}
        <button type="button" onMouseDown={deferUrlBlur} onClick={toggleFields} disabled={busy}
          aria-expanded={expanded} aria-controls={bodyId}
          aria-label={`${expanded ? "Collapse" : "Expand"} Graphics Link ${idx + 1}`}
          className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-gray-600 hover:bg-gray-200 focus-visible:outline-violet-500 dark:text-gray-300 dark:hover:bg-gray-700">
          <ChevronDown aria-hidden="true" className={`h-4 w-4 ${expanded ? "rotate-180" : ""}`} />
        </button>
      </div>
      {canShowPosition && <PlacementSwitch position={item.position} busy={busy}
        onSelect={value => update("position", value)} />}

      {/* Keep upload inputs mounted so a collapse never resets their drafts or progress. */}
        <div id={bodyId} hidden={!expanded} className="p-4">
          <div className="flex gap-4">
            {/* ── Left: form fields ── */}
            <div className={supportsReel ? "rb-workspace min-w-0 flex-1 space-y-4" : "flex-1 space-y-4 min-w-0"}>
              {/* Auto-generated ID — read-only display */}
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700">
                <span className="text-xs text-gray-400 dark:text-gray-500">
                  ID
                </span>
                <span className="text-sm font-mono font-semibold text-violet-600 dark:text-violet-400">
                  #{String(item.id)}
                </span>
                <span className="text-[10px] text-gray-400 dark:text-gray-500 ml-1">
                  (auto-generated)
                </span>
              </div>

              {/* Income Name ID — still editable */}
              {/* <div className="flex flex-col gap-1.5">
                <FieldLabel>Income Name ID</FieldLabel>
                <input type="number" value={String(item.incmNameId || "")} onChange={(e) => update("incmNameId", e.target.value)} className={inputCls} placeholder="e.g. 3" />
              </div> */}

              {supportsReel && (
                <div role="group" aria-label="Graphic size" className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-900">
                  {[["square", "Square 1:1"], ["reel", "Reel 9:16"]].map(([value, title]) => (
                    <button type="button" key={value} aria-pressed={format === value}
                      onClick={() => setFormat(value)}
                      className={`rounded-lg py-2 text-sm font-semibold transition-colors ${format === value
                        ? "bg-violet-600 text-white shadow-sm" : "text-gray-600 dark:text-gray-300"}`}>
                      {title}
                    </button>
                  ))}
                </div>
              )}
              {isRankB && (
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-gray-700 dark:text-gray-300">Footer text color</legend>
                  <div className="flex gap-2">
                    {["black", "white"].map((color) => (
                      <button key={color} type="button"
                        // Committing a URL inserts a preview above these buttons.
                        // Defer that blur until click so the target cannot move mid-tap.
                        onMouseDown={(e) => {
                          if (e.button === 0 && document.activeElement?.type === "url") e.preventDefault();
                        }}
                        onClick={(e) => {
                          e.currentTarget.focus({ preventScroll: true });
                          update("rankBFooterColor", color);
                        }}
                        aria-pressed={footerColor === color}
                        className="flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm capitalize text-gray-700 dark:text-gray-200 aria-pressed:border-violet-500 aria-pressed:ring-1 aria-pressed:ring-violet-500">
                        <span aria-hidden="true" style={{backgroundColor:color}} className="h-4 w-4 rounded-full border border-gray-300" />
                        {color}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{footerColor ? "Applies to all footer text on Square and Reel." : "Automatic contrast until you choose Black or White."}</p>
                </fieldset>
              )}
              <div className={supportsReel ? "rb-uploads" : undefined}>
              <div className={supportsReel ? "rb-media space-y-4" : "space-y-4"}
                data-rankb-panel={supportsReel ? "square" : undefined} data-visible={!showReel}>
                {supportsReel && <h3>Square <small>1080 × 1080</small></h3>}
              {!canShowRankNameImage && <GraphicShowcase label="Suggestion Image URL" onUploadStateChange={trackUpload}
                value={item.suggestionImage || ""}
                onChange={(v) => update("suggestionImage", v)}
                storagePath={`${storageBasePath}/suggestion`} provider={uploadProvider}
                placeholder="Paste URL or click ↑ to upload" />}

              {/* Background Image (url) — always shown */}
              <div className="flex flex-col gap-1.5">
                <FieldLabel required>{pairedMedia === "Video" ? "Video poster image" : "Background Image URL"}</FieldLabel>
                {canShowRankNameImage && <ZipFileHint name="Background.webp" />}
                <ImageUploadInput onUploadStateChange={trackUpload}
                  value={item.url || ""}
                  onChange={(v) => update("url", v)}
                  storagePath={`${storageBasePath}/graphics`}
                  provider={uploadProvider}
                  placeholder="Paste URL or click ↑ to upload"
                />
                {!canShowRankNameImage && item.suggestionImage?.trim() && item.suggestionImage !== item.url && (
                  <button
                    type="button"
                    onClick={() => update("url", item.suggestionImage)}
                    className="self-start px-3 py-2 rounded-xl border border-violet-200 dark:border-violet-600 bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-200 text-sm font-medium hover:bg-violet-100 dark:hover:bg-violet-500/20 transition-colors"
                  >
                    Use suggestion image as background
                  </button>
                )}
                {!canShowRankNameImage && item.suggestionImage?.trim() && !item.url?.trim() && (
                  <p className="text-xs text-gray-400">
                    Tip: Click above to reuse the suggestion image for the
                    background instead of uploading it again.
                  </p>
                )}
              </div>

              {/* For a paired design the movie belongs to the Video entry. */}
              {pairedMedia !== "Image" && <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-sky-50/50 dark:bg-sky-500/5 border border-sky-100 dark:border-sky-500/20">
                <FieldLabel>Background Video URL</FieldLabel>
                {canShowRankNameImage && <ZipFileHint name="Background.mp4" />}
                <VideoUploadInput onUploadStateChange={trackUpload}
                  value={item.backgroundVideoUrl || ""}
                  onChange={(v) => update("backgroundVideoUrl", v)}
                  storagePath={`${storageBasePath}/graphics-videos`}
                  provider={uploadProvider}
                  placeholder="Paste video URL or click ↑ to upload (max 18s)"
                />
              </div>}
              {isRankB && <>
                  <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-500/5 border border-emerald-100 dark:border-emerald-500/20">
                    <FieldLabel>Profile Mute Footer Image</FieldLabel>
                    <ZipFileHint name="ProfileMuteFooter.webp" />
                    {isRankB && <p className="text-xs text-gray-600 dark:text-gray-300">
                      Upload a 1080 × 120 strip. Match the “Best Wishes From” side to Image Placement.
                      Original shows the profile. Use this strip for profile details first and the company name last.
                    </p>}
                    <ImageUploadInput onUploadStateChange={trackUpload}
                      value={item.mute_footer || ""}
                      onChange={(v) => update("mute_footer", v)}
                      storagePath={`${storageBasePath}/profile-mute-footer`}
                      provider={uploadProvider}
                      placeholder="Paste URL or click ↑ to upload profile mute footer image"
                    />
                  </div>
              </>}
              </div>
              {supportsReel && (
                <div data-visible={showReel} className="rb-media space-y-4" data-rankb-panel="reel">
                  <h3>Reel <small>1080 × 1920</small></h3>
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>{pairedMedia === "Video" ? "Reel video poster image" : "Reel Background Image"}</FieldLabel>
                    <ZipFileHint name="ReelBackground.webp" />
                    <ImageUploadInput onUploadStateChange={trackUpload} value={item.reelBackgroundUrl || ""}
                      onChange={(v) => update("reelBackgroundUrl", v)}
                      storagePath={`${storageBasePath}/graphics`} provider={uploadProvider}
                      placeholder="Upload a 9:16 background or paste its URL" />
                  </div>
                  {(pairedMedia !== "Image" || item.reelBackgroundVideoUrl) && <div className="flex flex-col gap-1.5">
                    <FieldLabel>Reel Background Video</FieldLabel>
                    <ZipFileHint name="ReelBackground.mp4" />
                    <VideoUploadInput onUploadStateChange={trackUpload} value={item.reelBackgroundVideoUrl || ""}
                      onChange={(v) => update("reelBackgroundVideoUrl", v)}
                      storagePath={`${storageBasePath}/graphics-videos`} provider={uploadProvider}
                      placeholder="Upload a 9:16 video or paste its URL (max 18s)" />
                  </div>}
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {isRankB ? "Include the footer in the background." : "Use a plain 9:16 background. The rank, income badge, trip and footer come from this Square design."} Use the same achiever side as Square.{" "}
                    {item.reelBackgroundUrl?.trim() || item.reelBackgroundVideoUrl?.trim()
                      ? "The editor shows profile details first. Swipe for the company name."
                      : "Add a background image or video to enable Reel in the editor."}
                  </p>
                </div>
              )}
              </div>
              {supportsReel && <h3 className="text-sm font-semibold">Shared by Square and Reel</h3>}
              <div className={supportsReel ? "rb-shared" : "space-y-4"}>
              {/* nameImageUrl — ONLY Achievements / Achievements_B */}
              {canShowNameImage && (
                <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-violet-50/50 dark:bg-violet-500/5 border border-violet-100 dark:border-violet-500/20">
                  <FieldLabel>{nameImageLabel}</FieldLabel>
                  <ImageUploadInput onUploadStateChange={trackUpload}
                    value={item.nameImageUrl || ""}
                    onChange={(v) => update("nameImageUrl", v)}
                    storagePath={`${storageBasePath}/name-images`}
                    provider={uploadProvider}
                    placeholder="Paste URL or click ↑ to upload"
                  />
                </div>
              )}

              {/* rankNameImageUrl — ONLY Rank Promotion */}
              {canShowRankNameImage && (
                <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-amber-50/50 dark:bg-amber-500/5 border border-amber-100 dark:border-amber-500/20">
                  <FieldLabel>Upload Rank Name Image</FieldLabel>
                  <ZipFileHint name="RankName.webp" />
                  <ImageUploadInput onUploadStateChange={trackUpload}
                    value={item.rankNameImageUrl || ""}
                    onChange={(v) => update("rankNameImageUrl", v)}
                    storagePath={`${storageBasePath}/rank-name-images`}
                    provider={uploadProvider}
                    placeholder="Paste URL or click ↑ to upload rank name image"
                  />
                </div>
              )}

              {selType === "Bonanza_Premium" && [
                ["footerPhoneLeft", "Footer · phone icon left"],
                ["footerPhoneRight", "Footer · phone icon right"],
              ].map(([field, label]) => (
                <div key={field} className="flex flex-col gap-1.5">
                  <FieldLabel>{label}</FieldLabel>
                  <ImageUploadInput onUploadStateChange={trackUpload} value={item[field] || ""} onChange={value => update(field, value)}
                    storagePath={`${storageBasePath}/footers`} provider={uploadProvider}
                    placeholder="Paste URL or click ↑ to upload" />
                </div>
              ))}
              {/* bannerId — hidden for Festival, Today_Trending, ThankYou_Banner_B, Meeting */}
              {canShowBannerId && (
                <div className="flex flex-col gap-1.5">
                  <FieldLabel>{bannerLabel}</FieldLabel>
                  {canShowRankNameImage && <ZipFileHint name="IncomeBadge.webp" />}
                  <ImageUploadInput onUploadStateChange={trackUpload}
                    value={String(item.bannerId || "")}
                    onChange={(v) => update("bannerId", v)}
                    storagePath={`${storageBasePath}/badges`}
                    provider={uploadProvider}
                    placeholder="Paste URL or click ↑ to upload"
                  />
                  {selType === "Rank_Promotion" && (
                    <div className="flex flex-col gap-1.5 mt-2">
                      <FieldLabel>Badge Image Size</FieldLabel>
                      <div className="relative">
                        <SearchableSelect sortOrder="original"
                          aria-label="Badge Image Size"
                          value={
                            item.badgeSize === "medium" || item.badgeSize === "big"
                              ? item.badgeSize
                              : "small"
                          }
                          onChange={(e) => update("badgeSize", e.target.value)}
                          className={selectCls}
                        >
                          <option value="small">Small</option>
                          <option value="medium">Medium</option>
                          <option value="big">Big</option>
                        </SearchableSelect>
                        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Meeting badge image — ONLY Meeting / General Meeting */}
              {canShowMeetingBadgeImage && (
                <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-violet-50/50 dark:bg-violet-500/5 border border-violet-100 dark:border-violet-500/20">
                  <FieldLabel>Meeting Badge Image</FieldLabel>
                  <ImageUploadInput onUploadStateChange={trackUpload}
                    value={item.meeting_badge_image || ""}
                    onChange={(v) => update("meeting_badge_image", v)}
                    storagePath={`${storageBasePath}/meeting-badge-image`}
                    provider={uploadProvider}
                    placeholder="Paste URL or click ↑ to upload meeting badge image"
                  />
                </div>
              )}

              {/* Profile mute images — ONLY Rank Promotion / B / C */}
              {canShowProfileMuteImages && (
                <>
                  {!isRankB && <>
                  <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-500/5 border border-emerald-100 dark:border-emerald-500/20">
                    <FieldLabel>Profile Mute Footer Image</FieldLabel>
                    <ZipFileHint name="ProfileMuteFooter.webp" />
                    <ImageUploadInput onUploadStateChange={trackUpload}
                      value={item.mute_footer || ""}
                      onChange={(v) => update("mute_footer", v)}
                      storagePath={`${storageBasePath}/profile-mute-footer`}
                      provider={uploadProvider}
                      placeholder="Paste URL or click ↑ to upload profile mute footer image"
                    />
                  </div>

                  </>}
                  <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-500/5 border border-emerald-100 dark:border-emerald-500/20">
                    <FieldLabel>Trip Badge Image (optional)</FieldLabel>
                    <ZipFileHint name="TripBadge.webp" />
                    <ImageUploadInput onUploadStateChange={trackUpload}
                      value={item.trip_batch_image || ""}
                      onChange={(v) => update("trip_batch_image", v)}
                      storagePath={`${storageBasePath}/trip-batch-image`}
                      provider={uploadProvider}
                      placeholder="Upload a trip badge or paste a URL"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-500/5 border border-emerald-100 dark:border-emerald-500/20">
                    <FieldLabel>Trip Detail Image (with badge)</FieldLabel>
                    <ZipFileHint name="TripDetail.webp" />
                    <ImageUploadInput onUploadStateChange={trackUpload}
                      value={item.trip_detail_image || ""}
                      onChange={(v) => update("trip_detail_image", v)}
                      storagePath={`${storageBasePath}/trip-detail-image`}
                      provider={uploadProvider}
                      placeholder="Paste URL or click ↑ to upload trip detail image"
                    />
                  </div>
                </>
              )}

              {/* Date */}
              <div className="flex flex-col gap-1.5">
                <FieldLabel>Date</FieldLabel>
                <input
                  type="date"
                  value={item.Date || ""}
                  onChange={(e) => update("Date", e.target.value)}
                  className={inputCls}
                />
              </div>

              {/* Filter — always shown, options change based on type */}
              <div className="flex flex-col gap-1.5">
                <FieldLabel>
                  Filter{" "}
                  {isMeeting(selType) && (
                    <span className="text-[11px] text-gray-400 font-normal">
                      (Host visibility)
                    </span>
                  )}
                  {selType === "Welcome_Closing" && (
                    <span className="text-[11px] text-gray-400 font-normal">
                      (Select campaign)
                    </span>
                  )}
                </FieldLabel>
                <div className="relative">
                  <SearchableSelect
                    value={item.Filter ?? "true"}
                    onChange={(e) => update("Filter", e.target.value)}
                    className={selectCls}
                  >
                    {filterOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.name}
                      </option>
                    ))}
                  </SearchableSelect>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                </div>
              </div>

              {/* Status / active */}
              <div className="flex flex-col gap-1.5">
                <FieldLabel>Status</FieldLabel>
                <div className="relative">
                  <SearchableSelect
                    value={item.active ?? "true"}
                    onChange={(e) => update("active", e.target.value)}
                    className={selectCls}
                  >
                    <option value="true">Show</option>
                    <option value="false">Hide</option>
                  </SearchableSelect>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                </div>
              </div>
              </div>

              <button
                type="button"
                disabled={busy} onClick={() => requestDelete(() => onRemove(item._key))}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-red-500 hover:bg-red-600 text-white text-sm font-semibold transition-colors"
              >
                <TrashBin className="w-4 h-4" />
                {pairedMedia ? `Delete ${pairedMedia} entry only` : "Confirm Delete This Entry"}
              </button>
              {DeleteAuthModal}
              {BlockedToast}
            </div>
          </div>
        </div>
    </div>
  );
}

export function GraphicsLinksField({
  items, onChange, selType, issueKeySet, onItemRemove, trackUpload, busy, editorRef, showcase, issue: warning,
  storageBasePath = "templates", uploadProvider = "firebase",
}) {
  const root = useRef(null);
  const [key, choose] = useState(null);
  const groups = groupRankGraphics(items, selType);
  const selected = items.findIndex(row => row._key === key);
  const index = selected >= 0 ? selected : (groups[0]?.primary ?? 0);
  const active = items[index];
  const current = groups.findIndex(group => group.indices.includes(index));
  const group = groups[current];
  const paired = group?.indices.length === 2;
  const videoSelected = group?.video === index;
  const first = Math.floor(current / 5) * 5;
  const issue = (item, idx) => issueKeySet?.has(getGraphicsStableKey(item, idx));
  const show = () => root.current?.scrollIntoView({block: "start"});
  const valid = () => {
    const bad = root.current?.querySelector("input:invalid");
    if (!bad) return true;
    bad.reportValidity();
    return false;
  };
  const select = i => {
    if (!valid()) return;
    if (items[i]) choose(items[i]._key);
    requestAnimationFrame(show);
  };
  // External validation selects by source number. Only strip navigation
  // uses design numbers and follows the currently selected media.
  const selectDesign = n => {
    const target = groups[n];
    if (!target || busy) return;
    select(videoSelected && target.video >= 0 ? target.video : target.primary);
  };
  // TemplateTools.change applies a recipe to the latest form state. Earlier
  // forms bind setField("GraphicsLink") directly and accept a concrete array.
  const usesEditor = editorRef != null || typeof trackUpload === "function";
  const legacyRows = useRef(items);
  useLayoutEffect(() => { legacyRows.current = items; }, [items]);
  const changeRows = useCallback((recipe) => {
    if (usesEditor) {
      onChange(recipe);
      return;
    }
    const next = recipe(legacyRows.current);
    legacyRows.current = next;
    onChange(next);
  }, [onChange, usesEditor]);

  // In the non-rank editor, image tiles need suggestionImage. When a background
  // is entered on a link with no preview, reuse its URL without another upload.
  // Only follow subsequent edits for previews generated in this editing session.
  const autoPreviews = useRef(new Map());
  const handleFieldChange = useCallback((id, field, val) => {
    const background = field === "url" && !GRAPHIC_SHOWCASE_UPLOADS &&
      selType !== "Rank_Promotion" && selType !== "Rank_Promotion_B";
    const previous = autoPreviews.current.get(id);
    if (background) {
      const source = legacyRows.current.find(row => row._key === id);
      if (source && !source.Showcase_url && (!source.suggestionImage || source.suggestionImage === previous)) {
        autoPreviews.current.set(id, val);
      }
    }
    changeRows(rows => rows.map(row => {
      if (row._key !== id) return row;
      if (field === "url" && rankMediaLabel(row, selType) && row.url && row.suggestionImage === row.url) {
        return { ...row, url: val, suggestionImage: val };
      }
      if (background && !row.Showcase_url && (!row.suggestionImage || row.suggestionImage === previous)) {
        return { ...row, url: val, suggestionImage: val };
      }
      return { ...row, [field]: val };
    }));
  }, [changeRows, selType]);
  const handleAdd = () => {
    if (busy || !valid()) return;
    const next = {...emptyGraphicsLink(), position: selType === "Achievements" ? "right" : "left"};
    changeRows(rows => [...rows, next]);
    choose(next._key);
    requestAnimationFrame(() => {
      show();
      root.current?.querySelector('input[type=url]:enabled:not([hidden] *)')?.focus({preventScroll:true});
    });
  };
  useImperativeHandle(editorRef, () => ({ add:handleAdd, show, select }));
  const handleRemove = id => {
    const removedIndex = items.findIndex(item => item._key === id);
    if (removedIndex < 0 || busy) return;
    onItemRemove?.(items[removedIndex], removedIndex);
    const peer = groups.find(g => g.indices.includes(removedIndex))?.indices.find(i => i !== removedIndex);
    choose(items[peer]?._key || items[removedIndex+1]?._key || items[removedIndex-1]?._key || null);
    changeRows(rows => rows.filter(row => row._key !== id));
    requestAnimationFrame(show);
  };
  return <div ref={root} className="gl-root">
    <div className="gl-heading">
      <h2>{groups.length < items.length ? "Designs" : "Graphics Links"} <span>{groups.length}</span></h2>
      <button type="button" className="gl-add" disabled={busy} onClick={handleAdd}>
        <CirclePlus width={16} /> Add Graphics Link
      </button>
    </div>
    {warning && selType && <div className="gl-warning">
      <strong>Before notifying customers</strong>
      <p>{warning}</p>
      {!isRankPromotionType(selType) && active && String(active.active).toLowerCase() !== "false" && !active.url && !active.backgroundVideoUrl &&
        publicImage(showcase) && <button type="button" disabled={busy}
          onClick={() => {
            if (window.confirm("Use the showcase as the actual design background? Only choose this if it is a clean, ready-to-use background."))
              handleFieldChange(active._key, "url", showcase.trim());
          }}>Use showcase as background</button>}
    </div>}
    {active ? <>
      <div className="gl-strip" role="group" aria-label="Choose a graphic">
        <button type="button" disabled={busy || !first} aria-label="Previous five graphics" onClick={()=>selectDesign(first-5)}><ChevronLeft /></button>
        <div>
          {groups.slice(first,first+5).map((tile,offset) => {
            const row = items[tile.primary];
            const i = first + offset, flagged = tile.indices.some(raw => issue(items[raw], raw));
            const src = isRankPromotionType(selType) ? row.url || items[tile.video]?.url : row.suggestionImage || row.url;
            return <button type="button" key={row._key} disabled={busy} onClick={()=>selectDesign(i)}
              aria-pressed={i===current} aria-label={'Graphic '+(i+1)+(flagged?' · quality issue':'')}
              onContextMenu={e=>e.preventDefault()} className={flagged?'flagged':''}>
              {src && <img loading="lazy" draggable={false} src={src} alt="" />}
              <span>{i+1}</span>
            </button>;
          })}
        </div>
        <button type="button" disabled={busy || first+5>=groups.length} aria-label="Next five graphics" onClick={()=>selectDesign(first+5)}><ChevronRight /></button>
      </div>
      <div className="gl-heading gl-status">
        <button type="button" disabled={busy || !current} onClick={()=>selectDesign(current-1)}>‹ Previous</button>
        <span aria-live="polite">Editing {current+1} of {groups.length}</span>
        <button type="button" disabled={busy || current+1===groups.length} onClick={()=>selectDesign(current+1)}>Next ›</button>
      </div>
      {paired && <div className="mb-3">
        <div role="group" aria-label="Edit media" className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-900">
          {[["Image",group.image],["Video",group.video]].map(([label, raw]) => (
            <button key={label} type="button" disabled={busy} aria-pressed={index===raw}
              onClick={()=>select(raw)}
              className={`rounded-lg py-2 text-sm font-semibold transition-colors ${index===raw
                ? "bg-violet-600 text-white shadow-sm" : "text-gray-600 dark:text-gray-300"}`}>
              {label} · #{raw+1}
              {issue(items[raw],raw) && <span className="ml-1 text-xs">⚠ Issue</span>}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Changes apply only to the selected entry. Numbers match Quality Check.</p>
      </div>}
      {group.conflict && <div className="gl-warning" role="status">Multiple entries of the same media type use this design ID and side. Check each entry before saving.</div>}
      <GraphicsLinkRow key={active._key} item={active} idx={index} selType={selType}
        pairedMedia={paired ? (videoSelected ? "Video" : "Image") : undefined}
        hasIssue={issue(active,index)} onChange={handleFieldChange} onRemove={handleRemove}
        storageBasePath={storageBasePath} uploadProvider={uploadProvider} trackUpload={trackUpload} busy={busy} />
    </> : <p className="py-4 text-sm text-gray-500">Add your first graphic to start uploading.</p>}
  </div>;
}
