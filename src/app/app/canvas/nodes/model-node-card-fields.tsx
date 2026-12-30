import { PromptTemplatePicker } from './prompt-template-picker';
import { avatarLevel, avatarLevels } from '@/service/canvas/core/avatar-motion';
import { isHeyGenAvatarModel, templateKind } from '@/service/canvas/core/prompt-templates';
import { TalkingHeadFields } from './talking-head-fields';
import { TALKING_HEAD_CLIP_MODEL_ID } from '@/service/canvas/core/talking-head-clip';
import {
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import type { CanvasNodeData } from "@/model/canvas";
import { argolinkSeedModel, seedVideoCapabilities } from "@/service/argolink/seed-capabilities";
import { libraryCharacterChoices } from "@/app/app/canvas/nodes/character-menu-options";
import { CanvasTextDialogField } from "@/app/app/canvas/nodes/canvas-text-dialog-field";
import { CanvasPreviewSelect } from "@/app/app/canvas/nodes/canvas-preview-select";
import { artStyleOptions } from './explainer-settings-options';
import { gradeOptions } from './ffmpeg-style-previews';
import { ConcatVideoOrder } from "@/app/app/canvas/nodes/concat-video-order";
import { ConcatToSequenceButton } from "@/app/app/canvas/nodes/concat-to-sequence-button";
import { SequenceNodeSummary } from "@/app/app/canvas/nodes/sequence-node-summary";
import { SEQUENCE_MODEL_ID } from "@/model/canvas-sequence";
import { ModelNodeFailedBanner } from "@/app/app/canvas/nodes/model-node-failed-banner";
import { MotionFields } from '../motion/motion-fields';
import { isMotionTool } from '../motion/motion-options';
import { SketchFields } from './sketch-fields';
import { ReframeFields } from './reframe-fields';
import { DEPTH_REFRAME_MODEL_ID } from '@/service/canvas/core/depth-reframe';
import { SKETCH_ID } from './sketch-options';
import { ModelPromptField } from "@/app/app/canvas/nodes/model-prompt-field";
import { ImageReferenceRoles } from './image-reference-roles';
import { supportsImageRoles } from '@/service/canvas/core/image-reference-roles';
import { VideoPromptModeField } from "./video-prompt-mode-field";
import { supportsVideoPromptMode } from "@/service/canvas/core/video-prompt-mode";
import { SwapLightLookField } from "@/app/app/canvas/nodes/swap-light-look-field";
import { CaptionNodeFields } from "@/app/app/canvas/nodes/caption-node-fields";
import { FfmpegEditFields } from "@/app/app/canvas/nodes/ffmpeg-edit-fields";
import { FfmpegParamFields } from "@/app/app/canvas/nodes/ffmpeg-param-fields";
import { TtsVoiceFields } from './tts-voice-fields';
import { SmartEditReport } from "@/app/app/canvas/nodes/smart-edit-report";
import { VideoStyleTransferFields } from "@/app/app/canvas/nodes/video-style-transfer-fields";
import {
  OutdatedBanner,
} from "@/app/app/canvas/nodes/outdated-notice";
import type { ModelNodeCardView } from "@/app/app/canvas/nodes/model-node-card-view";
import { extractMediaUrl, readConnectedPromptText } from "@/service/canvas/core/graph";
import { HIGGSFIELD_KLING_45_ID } from '@/service/canvas/catalog/higgsfield-models';
import { KlingDraftControls } from './kling-draft-controls';
import { StartFrameRatio } from './start-frame-ratio';
import { modelRestrictions } from "@/service/canvas/core/model-restrictions";

import { AspectRatioSelect } from '@/presentation/components/aspect-ratio-select';

const ASPECT_OPTIONS = ["16:9", "9:16", "1:1", "3:4"] as const;
const RESOLUTION_OPTIONS = ["1k", "2k", "4k"] as const;


export function ModelNodeCardFields(view: ModelNodeCardView) {
  const { id, data, catalog, locale, nodes, edges, characterOptions, onUpdateNodeData, showAdvanced, setShowAdvanced, promptEditorOpen, setPromptEditorOpen, isZh, spec, isBusy, isFlowRunning, promptPort, isPromptWired, status, durationSeconds, activePreset, outdated, templateVars, toolParams, updateToolParam } = view;
  const motion = isMotionTool(spec.id);
  const seedModel = argolinkSeedModel(spec.providerModelId);
  const seedVideo = seedVideoCapabilities(spec.providerModelId);
  // Resolve the same media as submission without changing the saved text-mode ratio.
  const rules = modelRestrictions(spec);
  const frameEdge = rules.adaptiveFramesOnly ? edges.find(
    (edge) => edge.target === id && edge.targetHandle === "startImage",
  ) : undefined;
  const followsFrameRatio = Boolean(frameEdge);
  const showStartFrame = frameEdge && spec.id === HIGGSFIELD_KLING_45_ID;
  const source = showStartFrame && nodes.find(node => node.id === frameEdge.source);
  const frameUrl = source ? extractMediaUrl(source, frameEdge.sourceHandle) : undefined;
  // Match Seed pickers to the provider while accepting saved legacy values.
  const resolutionOptions: readonly string[] = motion ? rules.resolutions ?? [] : seedVideo?.resolutions ?? (seedModel ? ["1k", "2k"] : RESOLUTION_OPTIONS);
  const selectedResolution = motion ? data.resolution ?? rules.defaultResolution : data.resolution && resolutionOptions.includes(data.resolution)
    ? data.resolution
    : seedVideo ? "720p" : seedModel ? "2k" : spec.id === TALKING_HEAD_CLIP_MODEL_ID ? "1k" : data.resolution ?? "2k";
  const promptEdited = data.toolParams?.promptEdited === true;
  const wiredPrompt = isPromptWired ? readConnectedPromptText(id, nodes, edges, catalog) : undefined;
  const shownPrompt = isPromptWired && !promptEdited ? (wiredPrompt ?? "") : (data.prompt ?? "");
  const kind = promptPort && templateKind(spec);
  const templateField = kind === 'avatar' ? 'avatarTemplate' : 'promptTemplate';
  const savePrompt = (prompt: string, key?: string) => {
    onUpdateNodeData(
      id,
      // Editing the prompt requests AI generation rather than replaying the local scene.
      key || isPromptWired || (motion && toolParams.motionLocal) ? { prompt, toolParams: {
        ...toolParams, ...(key && { [templateField]: key }),
        ...(key && kind === 'avatar' && { expressiveness: avatarLevel(spec.providerModelId, key) }), ...(isPromptWired && { promptEdited: true }), ...(motion && { motionLocal: false }),
      } } : { prompt },
    );
  };
  return (
    <>
{/* Inline prompt & compact model parameters */}
  {promptPort && spec.id !== SEQUENCE_MODEL_ID ? (
    <>
      {spec.id === TALKING_HEAD_CLIP_MODEL_ID && <TalkingHeadFields isZh={isZh} disabled={isBusy || isFlowRunning}
        template={toolParams.avatarTemplate} onTemplate={(avatarTemplate) => updateToolParam('avatarTemplate', avatarTemplate)} />}
      {kind && spec.id !== TALKING_HEAD_CLIP_MODEL_ID && <PromptTemplatePicker key={kind} kind={kind} isZh={isZh} disabled={isBusy || isFlowRunning}
        text={shownPrompt} wired={isPromptWired && !promptEdited} preset={toolParams[templateField]} onApply={savePrompt} />}
      {isHeyGenAvatarModel(spec) && <div className="nodrag space-y-1 text-xs text-white/80">
        <fieldset disabled={isBusy || isFlowRunning}>
          <legend>{isZh ? '動作表現強度' : 'Motion expressiveness'}</legend>
          <div className="mt-1 flex rounded-lg border border-white/15 bg-[#0b0e14] p-1">
            {avatarLevels(spec.providerModelId).map(level => (
              <label key={level} className="flex-1">
                <input type="radio" className="peer sr-only" name={`motion-${id}`} value={level}
                  checked={level === (avatarLevel(spec.providerModelId, shownPrompt.trim() && toolParams.avatarTemplate, toolParams.expressiveness)
                    ?? (spec.providerModelId === 'heygen/avatar-iv' ? 'low' : 'default'))}
                  onChange={() => updateToolParam('expressiveness', level)} />
                <span className="grid min-h-11 cursor-pointer place-items-center rounded-md peer-checked:bg-[#c6f24b] peer-checked:font-semibold peer-checked:text-black peer-focus-visible:outline-2 peer-focus-visible:outline-white peer-disabled:opacity-50">
                  {isZh ? { low:'低', medium:'中', high:'高', less:'較少', default:'標準' }[level] : level[0].toUpperCase() + level.slice(1)}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>}
      <ModelPromptField
        inline={(kind === 'avatar' || !!toolParams[templateField]) && !!kind && !isBusy && !isFlowRunning && (!isPromptWired || promptEdited)}
        isZh={isZh}
        text={shownPrompt}
        vars={templateVars}
        wired={isPromptWired}
        label={spec.id === TALKING_HEAD_CLIP_MODEL_ID ? (isZh ? '講稿' : 'Transcript') : undefined}
        placeholder={spec.id === TALKING_HEAD_CLIP_MODEL_ID ? (isZh ? '角色要講的說話…' : 'What the character says…') : undefined}
        editorOpen={promptEditorOpen}
        onEdit={savePrompt}
        onOpenEditor={() => setPromptEditorOpen(true)}
        onCloseEditor={() => setPromptEditorOpen(false)}
      />
    </>
  ) : null}

  {supportsImageRoles(spec) && <ImageReferenceRoles {...view} />}
  {supportsVideoPromptMode(spec) ? (
    <VideoPromptModeField
      value={data.videoPromptMode}
      isZh={isZh}
      disabled={isBusy || isFlowRunning}
      onChange={(videoPromptMode) => onUpdateNodeData(id, { videoPromptMode })}
    />
  ) : null}

  {/* Provider-specific compact controls */}
  {spec.id === DEPTH_REFRAME_MODEL_ID ? <ReframeFields {...view} /> : spec.id === SKETCH_ID ? <SketchFields {...view} /> : spec.provider === "mentalok" ? (
    <div className="flex items-center justify-between gap-2">
      <label className="text-[10.5px] font-medium text-white/55">
        Preset
      </label>
      <select
        value={activePreset}
        onChange={(e) => onUpdateNodeData(id, { presetId: e.target.value })}
        className="nodrag max-w-[205px] flex-1 cursor-pointer rounded-[8px] border border-white/10 bg-[#0b0e14] px-2 py-1 text-[11px] text-white/90 focus:border-[#c6f24b]/60 focus:outline-none"
      >
        {spec.presets.map((preset) => (
          <option key={preset} value={preset}>
            {preset}
          </option>
        ))}
      </select>
    </div>
  ) : (
    <div className="grid grid-cols-2 gap-2">
      {spec.supportsAspectRatio ? (
        <div className="flex flex-col gap-1">
          <label className="text-[10px] text-white/50">
            {isZh ? "比例" : "Ratio"}
          </label>
          {showStartFrame ? (
            <StartFrameRatio key={frameUrl} src={frameUrl} isZh={isZh} />
          ) : (
            <AspectRatioSelect label={isZh?'比例':'Ratio'} disabled={followsFrameRatio}
              value={followsFrameRatio?'adaptive':data.aspectRatio??'16:9'}
              display={followsFrameRatio?(isZh?'跟隨首幀':'Match first frame'):undefined}
              options={motion || seedModel || spec.provider==='google' || spec.provider==='argolink' || spec.provider==='higgsfield'?spec.presets:ASPECT_OPTIONS}
              onChange={ratio=>onUpdateNodeData(id,{aspectRatio:ratio as CanvasNodeData['aspectRatio']})} />
          )}
        </div>
      ) : null}

      {spec.id === HIGGSFIELD_KLING_45_ID ? <KlingDraftControls {...view} /> : spec.supportsResolution ? (
        <div className="flex flex-col gap-1">
          <label className="text-[10px] text-white/50">
            {isZh ? "解析度" : "Resolution"}
          </label>
          <select
            value={selectedResolution}
            onChange={(e) =>
              onUpdateNodeData(id, {
                resolution: e.target.value as CanvasNodeData["resolution"],
              })
            }
            className="nodrag cursor-pointer rounded-[8px] border border-white/10 bg-[#0b0e14] px-2 py-1 text-[11px] text-white/90 focus:border-[#c6f24b]/60 focus:outline-none"
          >
            {resolutionOptions.map((res) => (
              <option key={res} value={res}>
                {res.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {((spec.category === "video" || motion) && spec.supportsDuration !== false) ||
      spec.id === "scro:talking-head" ||
      spec.id === "scro:swap" ||
      spec.id === "scro:teleport" ||
      spec.id === "scro:swap-render" ||
      spec.id === "scro:teleport-render" ? (
        <div className="col-span-full flex flex-col gap-1">
          <label className="text-[10px] text-white/50">
            {isZh ? "秒數" : "Duration"} ({durationSeconds}s)
          </label>
          <input
            type="range" aria-label={isZh?'影片秒數':'Video duration'} aria-valuetext={`${durationSeconds}s`} step={1}
            min={spec.minDurationSeconds ?? 5}
            max={spec.maxDurationSeconds ?? 15}
            value={durationSeconds}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              if (Number.isFinite(parsed)) {
                onUpdateNodeData(id, { durationSeconds: parsed });
              }
            }}
            className="nodrag nopan w-full accent-[#c6f24b]"
          />
          <div aria-hidden="true" className="flex justify-between text-[10px] text-white/50"><span>{spec.minDurationSeconds ?? 5}s</span><span>{spec.maxDurationSeconds ?? 15}s</span></div>
        </div>
      ) : null}
    </div>
  )}

  {spec.id === "scro:video-style-transfer" ? (
    <VideoStyleTransferFields
      id={id}
      data={data}
      catalog={catalog}
      locale={locale}
      isZh={isZh}
      disabled={isBusy || isFlowRunning}
      toolParams={toolParams}
      onUpdateNodeData={onUpdateNodeData}
    />
  ) : null}

  {/* Scro Tool & FFmpeg Node Controls */}
  {motion && <MotionFields {...view} />}
  {spec.provider === "scro" && !motion &&
  spec.id !== SKETCH_ID && spec.id !== DEPTH_REFRAME_MODEL_ID &&
  spec.id !== "scro:explainer-frame" &&
  spec.id !== "scro:director-frame" &&
  spec.id !== "scro:teleport-render" &&
  spec.id !== "scro:video-style-transfer" ? (
    <div className="space-y-2 rounded-[10px] border border-white/8 bg-[#0b0e14]/80 p-2">
      <CaptionNodeFields
        modelId={spec.id}
        isZh={isZh}
        language={String(toolParams.captionLanguage ?? data.presetId ?? "yue")}
        text={data.text}
        onLanguage={(captionLanguage) =>
          onUpdateNodeData(id, {
            presetId: captionLanguage,
            toolParams: { ...toolParams, captionLanguage },
          })
        }
        onText={(text) => onUpdateNodeData(id, { text })}
      />
      <FfmpegParamFields modelId={spec.id} isZh={isZh} toolParams={toolParams} onToolParam={updateToolParam} />
      <SmartEditReport modelId={spec.id} isZh={isZh} text={data.text} />
      {(spec.id === "scro:talking-head" ||
        spec.id === "scro:explainer" ||
        spec.id === "scro:swap" ||
        spec.id === "scro:life" ||
        spec.id === "scro:poster") && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-white/50">
            {isZh ? "角色 Character" : "Character"}
          </span>
          <CanvasPreviewSelect
            value={String(toolParams.characterId ?? "")}
            ariaLabel={isZh ? "角色" : "Character"}
            options={libraryCharacterChoices(
              characterOptions,
              isZh ? "（不指定 / 使用連線圖片）" : "(None / Use wired image)",
            )}
            onChange={(characterId) => updateToolParam("characterId", characterId || undefined)}
          />
        </div>
      )}

      {(spec.id === "scro:talking-head" ||
        spec.id === "scro:explainer" ||
        spec.id === "scro:tts" ||
        spec.id === TALKING_HEAD_CLIP_MODEL_ID) && (
        <div className={spec.id === "scro:tts" || spec.id === TALKING_HEAD_CLIP_MODEL_ID ? "flex flex-col gap-1.5" : "grid grid-cols-2 gap-1.5"}>
          <div className="flex flex-col gap-1">
            <label className="text-[10px] text-white/50">
              {isZh ? "語言" : "Language"}
            </label>
            <select
              value={String(toolParams.language ?? "yue")}
              onChange={(e) => updateToolParam("language", e.target.value)}
              className="nodrag cursor-pointer rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
            >
              <option value="yue">廣東話 (yue)</option>
              <option value="zh">國語 (zh)</option>
              <option value="en">English (en)</option>
              {(spec.id === 'scro:tts' || spec.id === TALKING_HEAD_CLIP_MODEL_ID) && <>
                <option value="ja">日本語 (ja)</option>
                <option value="ko">한국어 (ko)</option>
              </>}
            </select>
          </div>

          {spec.id === "scro:tts" || spec.id === TALKING_HEAD_CLIP_MODEL_ID ? (
            <TtsVoiceFields key={id} toolParams={toolParams} isZh={isZh} disabled={isBusy || isFlowRunning}
              characterOptions={characterOptions}
              onChange={(patch) => onUpdateNodeData(id, { toolParams: { ...toolParams, ...patch } })} />
          ) : spec.id === "scro:explainer" ? (
            <div className="flex flex-col gap-1">
              <label className="text-[10px] text-white/50">
                {isZh ? "片長預設" : "Target"}
              </label>
              <select
                value={String(toolParams.durationPreset ?? "30s")}
                onChange={(e) => {
                  const preset = e.target.value;
                  const secs =
                    preset === "15s" ? 15 : preset === "45s" ? 45 : preset === "60s" ? 60 : 30;
                  onUpdateNodeData(id, {
                    durationSeconds: secs,
                    toolParams: { ...toolParams, durationPreset: preset },
                  });
                }}
                className="nodrag cursor-pointer rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
              >
                <option value="15s">15s</option>
                <option value="30s">30s</option>
                <option value="45s">45s</option>
                <option value="60s">60s</option>
              </select>
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <label className="text-[10px] text-white/50">
                {isZh ? "取景" : "Framing"}
              </label>
              <select
                value={String(toolParams.framing ?? "collarbone-close")}
                onChange={(e) => updateToolParam("framing", e.target.value)}
                className="nodrag cursor-pointer rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
              >
                <option value="collarbone-close">{isZh ? "鎖骨特寫" : "Close"}</option>
                <option value="waist-up">{isZh ? "半身" : "Waist-up"}</option>
                <option value="handheld-selfie">{isZh ? "手持自拍" : "Selfie"}</option>
                <option value="full-body">{isZh ? "全身" : "Full body"}</option>
              </select>
            </div>
          )}
        </div>
      )}

      {spec.id === "scro:tts" || spec.id === TALKING_HEAD_CLIP_MODEL_ID ? (
        <div className="flex items-center justify-between gap-2">
          <label className="text-[10px] text-white/50">
            {isZh ? "語速" : "Speed"} ({Number(toolParams.ttsSpeed ?? 1).toFixed(2)}x)
          </label>
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.05}
            value={Number(toolParams.ttsSpeed ?? 1)}
            onChange={(e) => updateToolParam("ttsSpeed", Number(e.target.value))}
            className="nodrag w-28 accent-[#c6f24b]"
          />
        </div>
      ) : null}

      {spec.id === "scro:explainer" ? (
        <div className="flex flex-col gap-1">
          <label className="text-[10px] text-white/50">
            {isZh ? "解說風格" : "Director Style"}
          </label>
          <CanvasPreviewSelect
            ariaLabel={isZh ? '解說風格' : 'Director Style'}
            value={String(toolParams.skillSlug ?? 'cartoon-explainer-video-director')}
            options={artStyleOptions(isZh)}
            onChange={next => updateToolParam('skillSlug', next)}
          />
        </div>
      ) : null}

      {spec.id === "scro:swap" || spec.id === "scro:swap-render" ? (
        <div className="space-y-1.5">
          <div className="flex flex-col gap-1">
            <label className="text-[10px] text-white/50">
              {isZh ? "換角模式" : "Swap Mode"}
            </label>
            <select
              value={String(toolParams.swapMode ?? "character")}
              onChange={(e) => updateToolParam("swapMode", e.target.value)}
              className="nodrag disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
            >
              <option value="character">{isZh ? "角色替換 (Character)" : "Character Swap"}</option>
              <option value="object">{isZh ? "物件／穿搭替換 (Object)" : "Object / Outfit"}</option>
              <option value="relight">{isZh ? "電影打光 (Relight)" : "Relight Video"}</option>
              {spec.id === "scro:swap" ? (
                <option value="colorfix">{isZh ? "H3 Soft 調色" : "H3 Soft Color Fix"}</option>
              ) : null}
            </select>
          </div>
          {toolParams.swapMode === "object" ? (
            <div className="grid grid-cols-2 gap-1.5">
              <CanvasTextDialogField
                multiline={false}
                value={String(toolParams.objectTarget ?? "")}
                onValue={(objectTarget) => updateToolParam("objectTarget", objectTarget)}
                placeholder={isZh ? "目標物 (e.g. jacket)" : "Target (e.g. jacket)"}
                dialogLabel={isZh ? "編輯目標物" : "Edit target"}
                className="nodrag disabled:cursor-not-allowed disabled:opacity-50 rounded-[7px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
              />
              <select
                value={String(toolParams.objectEditMode ?? "change")}
                onChange={(e) => updateToolParam("objectEditMode", e.target.value)}
                className="nodrag disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer rounded-[7px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
              >
                <option value="change">Change</option>
                <option value="add">Add</option>
                <option value="remove">Remove</option>
              </select>
            </div>
          ) : null}
          {toolParams.swapMode === "relight" ? (
            <SwapLightLookField
              isZh={isZh}
              value={typeof toolParams.lightLookId === "string" ? toolParams.lightLookId : undefined}
              onChange={(lightLookId) => updateToolParam("lightLookId", lightLookId)}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  ) : null}

  {spec.provider === "ffmpeg" ? (
    <div className="space-y-2 rounded-[10px] border border-white/8 bg-[#0b0e14]/80 p-2">
      {spec.id === 'ffmpeg:scene-detect' && data.text ? (
        <>
          <textarea readOnly aria-label={isZh ? '鏡頭區間（秒）' : 'Shot ranges (s)'} value={data.text} rows={3}
            className="nodrag nopan nowheel w-full resize-y rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90" />
          {!outdated && status === 'completed' && !isFlowRunning ? <ConcatToSequenceButton nodeId={id} isZh={isZh} /> : null}
        </>
      ) : null}
      {spec.id === "ffmpeg:layout" ? <ConcatVideoOrder nodeId={id} isZh={isZh} /> : null}
      {spec.id === "ffmpeg:concat" ? (
        <>
          <ConcatVideoOrder nodeId={id} isZh={isZh} />
          <ConcatToSequenceButton nodeId={id} isZh={isZh} />
        </>
      ) : null}
      {spec.id === SEQUENCE_MODEL_ID ? <SequenceNodeSummary nodeId={id} isZh={isZh} /> : null}
      {spec.id === "ffmpeg:audio-concat" ? <ConcatVideoOrder nodeId={id} isZh={isZh} port="audios" /> : null}

      {spec.id === "ffmpeg:audio-mux" ? (
        <div className="grid grid-cols-2 gap-1.5">
          <div className="flex flex-col gap-1">
            <label className="text-[10px] text-white/50">
              {isZh ? "混音模式" : "Mix Mode"}
            </label>
            <select
              value={String(toolParams.ffmpegMixMode ?? "replace")}
              onChange={(e) => updateToolParam("ffmpegMixMode", e.target.value)}
              className="nodrag cursor-pointer rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
            >
              <option value="replace">{isZh ? "替換音軌" : "Replace"}</option>
              <option value="mix-ducking">{isZh ? "壓低原聲混音" : "Mix + Duck"}</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[10px] text-white/50">
              {isZh ? "音量" : "Gain"} ({Number(toolParams.ffmpegAudioGainDb ?? 0)}dB)
            </label>
            <input
              type="number"
              min={-24}
              max={12}
              value={Number(toolParams.ffmpegAudioGainDb ?? 0)}
              onChange={(e) => updateToolParam("ffmpegAudioGainDb", Number(e.target.value))}
              className="nodrag rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
            />
          </div>
        </div>
      ) : null}

      {spec.id === "ffmpeg:trim-speed" ? (
        <div className="space-y-1.5">
          <div className="grid grid-cols-3 gap-1.5">
            <input
              type="number"
              min={0}
              step={0.1}
              value={Number(toolParams.ffmpegStartSec ?? 0)}
              onChange={(e) => updateToolParam("ffmpegStartSec", Number(e.target.value))}
              placeholder="Start s"
              className="nodrag disabled:cursor-not-allowed disabled:opacity-50 rounded-[7px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
            />
            <input
              type="number"
              min={0}
              step={0.1}
              value={toolParams.ffmpegEndSec !== undefined ? Number(toolParams.ffmpegEndSec) : ""}
              onChange={(e) =>
                updateToolParam(
                  "ffmpegEndSec",
                  e.target.value === "" ? undefined : Number(e.target.value),
                )
              }
              placeholder="End s"
              className="nodrag disabled:cursor-not-allowed disabled:opacity-50 rounded-[7px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
            />
            <input
              type="number"
              min={0.25}
              max={4}
              step={0.05}
              value={Number(toolParams.ffmpegSpeed ?? 1)}
              onChange={(e) => updateToolParam("ffmpegSpeed", Number(e.target.value))}
              placeholder="Speed"
              className="nodrag rounded-[7px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 text-[10.5px] text-white/70">
            <input
              type="checkbox"
              checked={Boolean(toolParams.ffmpegTrimSilence)}
              onChange={(e) => updateToolParam("ffmpegTrimSilence", e.target.checked)}
              className="nodrag accent-[#c6f24b]"
            />
            {isZh ? "自動裁走頭尾靜音" : "Trim leading/trailing silence"}
          </label>
        </div>
      ) : null}

      {spec.id === "ffmpeg:transform" ? (
        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={String(toolParams.ffmpegCropMode ?? "center-crop")}
            onChange={(e) => updateToolParam("ffmpegCropMode", e.target.value)}
            className="nodrag cursor-pointer rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90"
          >
            <option value="center-crop">{isZh ? "置中裁切" : "Center Crop"}</option>
            <option value="fit-pad">{isZh ? "等比留黑邊" : "Fit Pad"}</option>
          </select>
          <CanvasPreviewSelect
            ariaLabel={isZh ? '調色' : 'Color grade'}
            value={String(toolParams.ffmpegColorGrade ?? 'none')}
            options={gradeOptions(isZh, true)}
            onChange={next => updateToolParam('ffmpegColorGrade', next)}
          />
        </div>
      ) : null}

      <FfmpegEditFields
        modelId={spec.id}
        isZh={isZh}
        toolParams={toolParams}
        onToolParam={updateToolParam}
        prompt={data.prompt}
        promptWired={isPromptWired}
        onPrompt={(prompt) => onUpdateNodeData(id, { prompt })}
      />
      <FfmpegParamFields modelId={spec.id} isZh={isZh} toolParams={toolParams} onToolParam={updateToolParam} />
      {spec.id === "ffmpeg:color-grade" ? (
        <CanvasPreviewSelect
          ariaLabel={isZh ? '調色' : 'Color grade'}
          value={String(toolParams.gradeLook ?? 'jutsu')}
          options={gradeOptions(isZh)}
          onChange={next => updateToolParam('gradeLook', next)}
        />
      ) : null}
    </div>
  ) : null}

  {/* Collapsible Advanced options (Mentalok negativePrompt & seed) */}
  {spec.provider === "mentalok" && promptPort ? (
    <div>
      <button
        type="button"
        onClick={() => setShowAdvanced((v) => !v)}
        className="nodrag flex cursor-pointer items-center gap-1 text-[10.5px] text-white/45 transition hover:text-white/75"
      >
        {showAdvanced ? (
          <ChevronDown className="h-3 w-3" />
        ) : (
          <ChevronRight className="h-3 w-3" />
        )}
        {isZh ? "進階參數（負向詞 / Seed）" : "Advanced (Negative / Seed)"}
      </button>
      {showAdvanced ? (
        <div className="mt-2 space-y-1.5 rounded-[10px] border border-white/6 bg-[#0b0e14]/70 p-2">
          <CanvasTextDialogField
            multiline={false}
            value={data.negativePrompt ?? ""}
            onValue={(negativePrompt) => onUpdateNodeData(id, { negativePrompt })}
            placeholder="Negative prompt (optional)"
            dialogLabel={isZh ? "編輯負向詞" : "Edit negative prompt"}
            className="nodrag w-full rounded-[7px] border border-white/10 bg-[#0b0e14] px-2 py-1 text-[11px] text-white/85 placeholder:text-white/30 focus:border-[#c6f24b]/50 focus:outline-none"
          />
          <input
            type="number"
            value={data.seed ?? ""}
            onChange={(e) => {
              const raw = e.target.value.trim();
              onUpdateNodeData(id, {
                seed: raw === "" ? undefined : Number(raw),
              });
            }}
            placeholder="Seed (random if blank)"
            className="nodrag w-full rounded-[7px] border border-white/10 bg-[#0b0e14] px-2 py-1 text-[11px] text-white/85 placeholder:text-white/30 focus:border-[#c6f24b]/50 focus:outline-none"
          />
        </div>
      ) : null}
    </div>
  ) : null}

  {!view.wait && status === "failed" ? <ModelNodeFailedBanner data={data} isZh={isZh} /> : null}

  {outdated ? <OutdatedBanner reason={outdated} isZh={isZh} /> : null}
    </>
  );
}
