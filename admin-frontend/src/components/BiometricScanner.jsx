import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  FormControlLabel,
  LinearProgress,
  Paper,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import ArrowBack from "@mui/icons-material/ArrowBack";
import CameraAlt from "@mui/icons-material/CameraAlt";
import CheckCircle from "@mui/icons-material/CheckCircle";
import FaceRetouchingNatural from "@mui/icons-material/FaceRetouchingNatural";
import Refresh from "@mui/icons-material/Refresh";
import Security from "@mui/icons-material/Security";
import Visibility from "@mui/icons-material/Visibility";
import { apiRequest } from "../api/client";
import { getLocalDateISO } from "../utils/datetime";

const ENROLL_STEPS = [
  {
    key: "front",
    title: "Look Straight Ahead",
    hint: "Center face inside HUD ring",
  },
  { key: "left", title: "Turn Slightly Left", hint: "Rotate head ~20° left" },
  {
    key: "right",
    title: "Turn Slightly Right",
    hint: "Rotate head ~20° right",
  },
  { key: "up", title: "Tilt Slightly Up", hint: "Raise chin slightly" },
  { key: "down", title: "Tilt Slightly Down", hint: "Lower chin slightly" },
];

function estimateHeadPose(landmarks) {
  if (!landmarks || landmarks.length < 400) return { yaw: 0, pitch: 0 };
  const nose = landmarks[1];
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  const chin = landmarks[152];
  const forehead = landmarks[10];
  const eyeMidX = (leftEye.x + rightEye.x) / 2;
  const eyeDist = Math.max(0.01, Math.abs(rightEye.x - leftEye.x));
  const yaw = (nose.x - eyeMidX) / eyeDist;
  const faceMidY = (forehead.y + chin.y) / 2;
  const faceHeight = Math.max(0.01, Math.abs(chin.y - forehead.y));
  const pitch = (nose.y - faceMidY) / faceHeight;
  return { yaw, pitch };
}

function computeMirroredFaceBox(landmarks) {
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (let i = 0; i < landmarks.length; i += 1) {
    const pt = landmarks[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  const padX = (maxX - minX) * 0.08;
  const padY = (maxY - minY) * 0.1;
  const leftPct = Math.max(0, (1 - Math.min(1, maxX + padX)) * 100);
  const rightPct = Math.min(100, (1 - Math.max(0, minX - padX)) * 100);
  const topPct = Math.max(0, (minY - padY) * 100);
  const bottomPct = Math.min(100, (maxY + padY) * 100);
  return {
    leftPct,
    topPct,
    widthPct: Math.max(8, rightPct - leftPct),
    heightPct: Math.max(10, bottomPct - topPct),
  };
}

function matchesTargetAngle(angleKey, pose) {
  const { yaw, pitch } = pose;
  if (angleKey === "front")
    return Math.abs(yaw) < 0.14 && Math.abs(pitch) < 0.15;
  if (angleKey === "left") return Math.abs(yaw) > 0.14 && yaw > 0;
  if (angleKey === "right") return Math.abs(yaw) > 0.14 && yaw < 0;
  if (angleKey === "up") return pitch < -0.06;
  if (angleKey === "down") return pitch > 0.08;
  return false;
}

function HolographicFaceMeshSVG() {
  return (
    <svg
      viewBox="0 0 200 240"
      className="mx-auto h-52 w-44 drop-shadow-[0_0_12px_rgba(0,229,255,0.65)]"
    >
      <g fill="none" stroke="#38bdf8" strokeWidth="1.25" strokeOpacity="0.88">
        <polygon points="100,20 62,38 42,82 46,145 72,196 100,218 128,196 154,145 158,82 138,38" />
        <polyline points="62,38 100,52 138,38" />
        <polyline points="42,82 74,78 100,52 126,78 158,82" />
        <polyline points="100,20 100,218" strokeOpacity="0.55" />
        <polyline points="42,82 72,110 100,104 128,110 158,82" />
        <polyline points="46,145 76,140 100,148 124,140 154,145" />
        <polyline points="72,196 86,172 100,174 114,172 128,196" />
        <ellipse
          cx="76"
          cy="96"
          rx="13"
          ry="6"
          stroke="#00e5ff"
          strokeWidth="1.5"
        />
        <ellipse
          cx="124"
          cy="96"
          rx="13"
          ry="6"
          stroke="#00e5ff"
          strokeWidth="1.5"
        />
        <polygon points="100,98 90,132 110,132" stroke="#00e5ff" />
        <polygon points="80,164 100,158 120,164 100,174" stroke="#00e5ff" />
        <line x1="46" y1="145" x2="80" y2="164" />
        <line x1="154" y1="145" x2="120" y2="164" />
        <line x1="74" y1="78" x2="76" y2="96" />
        <line x1="126" y1="78" x2="124" y2="96" />
      </g>
      {[
        [100, 20],
        [62, 38],
        [138, 38],
        [42, 82],
        [158, 82],
        [100, 52],
        [76, 96],
        [124, 96],
        [100, 104],
        [90, 132],
        [110, 132],
        [46, 145],
        [154, 145],
        [80, 164],
        [120, 164],
        [100, 218],
      ].map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r="2.6" fill="#00e5ff" />
      ))}
    </svg>
  );
}

export default function BiometricScanner({
  mode = "attendance", // 'enroll' | 'attendance'
  identifyMode = "kiosk",
  autoIdentify = true,
  onCompleteEnroll,
  onCaptureAttendance,
  onBack,
  submitting = false,
  refreshTrigger = 0,
  headerTitle = "FACE RECOGNITION",
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const landmarkerRef = useRef(null);
  const rafRef = useRef(null);
  const identifyingRef = useRef(false);
  const lastIdentifyAtRef = useRef(0);
  const lastFaceSeenAtRef = useRef(0);
  const autoMarkedRef = useRef(false);
  const autoCooldownUntilRef = useRef(0);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [mediapipeActive, setMediapipeActive] = useState(false);
  const [faceDetected, setFaceDetected] = useState(false);
  const [faceBox, setFaceBox] = useState(null);
  const [blinkDetected, setBlinkDetected] = useState(false);
  const [autoCaptureHold, setAutoCaptureHold] = useState(0);
  const [identifyState, setIdentifyState] = useState(null);
  const [autoMarkOnBlink, setAutoMarkOnBlink] = useState(
    identifyMode === "kiosk",
  );
  const [stepIdx, setStepIdx] = useState(0);
  const [capturedFrames, setCapturedFrames] = useState({});

  const activeStep = ENROLL_STEPS[stepIdx];

  const captureSnapshot = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return null;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.9);
  }, []);

  const runLiveIdentify = useCallback(async () => {
    if (mode !== "attendance" || !autoIdentify || identifyingRef.current)
      return;
    const snap = captureSnapshot();
    if (!snap) return;

    identifyingRef.current = true;
    lastIdentifyAtRef.current = Date.now();
    setIdentifyState((prev) =>
      prev?.status === "matched" ? prev : { status: "scanning" },
    );

    try {
      const res = await apiRequest("/api/faces/identify", {
        method: "POST",
        body: JSON.stringify({
          image_base64: snap,
          mode: identifyMode,
          local_date: getLocalDateISO(),
        }),
      });

      if (res.face_box && !mediapipeActive) {
        setFaceBox({
          leftPct: Math.max(0, (1 - (res.face_box.x + res.face_box.w)) * 100),
          topPct: Math.max(0, res.face_box.y * 100),
          widthPct: Math.max(8, res.face_box.w * 100),
          heightPct: Math.max(10, res.face_box.h * 100),
        });
      }

      if (res.matched && res.member) {
        setIdentifyState({ status: "matched", data: res });
      } else if (res.face_detected) {
        setIdentifyState({ status: "unknown", data: res });
      }
    } catch {
      // ignore transient network errors
    } finally {
      identifyingRef.current = false;
    }
  }, [mode, autoIdentify, captureSnapshot, identifyMode, mediapipeActive]);

  useEffect(() => {
    if (refreshTrigger > 0 && mode === "attendance" && faceDetected) {
      runLiveIdentify();
    }
  }, [refreshTrigger, mode, faceDetected, runLiveIdentify]);

  useEffect(() => {
    let cancelled = false;
    async function initCameraAndAI() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraReady(true);
      } catch {
        setCameraError(
          "Camera access blocked or unavailable. Please allow webcam permission.",
        );
        return;
      }

      try {
        const vision = await import("@mediapipe/tasks-vision");
        const { FaceLandmarker, FilesetResolver } = vision;
        const fileset = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm",
        );
        const landmarker = await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
            delegate: "GPU",
          },
          outputFaceBlendshapes: true,
          runningMode: "VIDEO",
          numFaces: 1,
        });
        if (!cancelled) {
          landmarkerRef.current = landmarker;
          setMediapipeActive(true);
        }
      } catch {
        if (!cancelled) setMediapipeActive(false);
      }
    }
    initCameraAndAI();
    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (streamRef.current)
        streamRef.current.getTracks().forEach((t) => t.stop());
      if (landmarkerRef.current?.close) {
        try {
          landmarkerRef.current.close();
        } catch {}
      }
    };
  }, []);

  useEffect(() => {
    if (!cameraReady || !mediapipeActive) return;
    let lastVideoTime = -1;
    let holdCounter = 0;

    const tick = () => {
      const video = videoRef.current;
      const landmarker = landmarkerRef.current;
      if (
        video &&
        landmarker &&
        video.readyState >= 2 &&
        video.currentTime !== lastVideoTime
      ) {
        lastVideoTime = video.currentTime;
        try {
          const result = landmarker.detectForVideo(video, performance.now());
          const hasFace = Boolean(
            result?.faceLandmarks && result.faceLandmarks.length > 0,
          );
          setFaceDetected(hasFace);

          if (hasFace) {
            const landmarks = result.faceLandmarks[0];
            lastFaceSeenAtRef.current = Date.now();
            setFaceBox(computeMirroredFaceBox(landmarks));

            const blendshapes = result.faceBlendshapes?.[0]?.categories || [];
            const blinkL =
              blendshapes.find((c) => c.categoryName === "eyeBlinkLeft")
                ?.score || 0;
            const blinkR =
              blendshapes.find((c) => c.categoryName === "eyeBlinkRight")
                ?.score || 0;
            if (blinkL > 0.38 || blinkR > 0.38) setBlinkDetected(true);

            if (mode === "attendance" && autoIdentify) {
              if (
                Date.now() - lastIdentifyAtRef.current > 1400 &&
                !identifyingRef.current
              ) {
                runLiveIdentify();
              }
            }

            if (
              mode === "enroll" &&
              activeStep &&
              !capturedFrames[activeStep.key]
            ) {
              const pose = estimateHeadPose(landmarks);
              if (matchesTargetAngle(activeStep.key, pose)) {
                holdCounter += 1;
                setAutoCaptureHold(Math.min(100, holdCounter * 10));
                if (holdCounter >= 10) {
                  const snap = captureSnapshot();
                  if (snap) {
                    setCapturedFrames((prev) => ({
                      ...prev,
                      [activeStep.key]: snap,
                    }));
                    holdCounter = 0;
                    setAutoCaptureHold(0);
                    setStepIdx((idx) =>
                      Math.min(ENROLL_STEPS.length - 1, idx + 1),
                    );
                  }
                }
              } else {
                holdCounter = Math.max(0, holdCounter - 1);
                setAutoCaptureHold(Math.min(100, holdCounter * 10));
              }
            }
          } else {
            holdCounter = 0;
            setAutoCaptureHold(0);
            if (Date.now() - lastFaceSeenAtRef.current > 900) {
              setFaceBox(null);
              setIdentifyState(null);
              setBlinkDetected(false);
              autoMarkedRef.current = false;
            }
          }
        } catch {}
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [
    cameraReady,
    mediapipeActive,
    mode,
    autoIdentify,
    stepIdx,
    capturedFrames,
    activeStep,
    captureSnapshot,
    runLiveIdentify,
  ]);

  useEffect(() => {
    if (
      !cameraReady ||
      mediapipeActive ||
      mode !== "attendance" ||
      !autoIdentify
    )
      return;
    const timer = setInterval(runLiveIdentify, 1800);
    return () => clearInterval(timer);
  }, [cameraReady, mediapipeActive, mode, autoIdentify, runLiveIdentify]);

  useEffect(() => {
    if (
      mode === "attendance" &&
      autoMarkOnBlink &&
      blinkDetected &&
      identifyState?.status === "matched" &&
      !submitting &&
      !autoMarkedRef.current &&
      Date.now() > autoCooldownUntilRef.current
    ) {
      autoMarkedRef.current = true;
      autoCooldownUntilRef.current = Date.now() + 8000;
      const snap = captureSnapshot();
      if (snap)
        onCaptureAttendance?.({
          image_base64: snap,
          liveness_verified_client: true,
          action: "auto",
        });
    }
  }, [
    mode,
    autoMarkOnBlink,
    blinkDetected,
    identifyState,
    submitting,
    captureSnapshot,
    onCaptureAttendance,
  ]);

  const capturedCount = Object.keys(capturedFrames).length;
  const scanPercent =
    mode === "enroll"
      ? Math.round(
          ((capturedCount + autoCaptureHold / 100) / ENROLL_STEPS.length) * 100,
        )
      : identifyState?.status === "matched"
        ? Math.round((identifyState.data.confidence || 0.92) * 100)
        : faceDetected
          ? blinkDetected
            ? 85
            : 58
          : 18;

  const showFloatingHud = mode === "attendance" && faceBox;
  const hudCenterX = faceBox
    ? Math.min(72, Math.max(28, faceBox.leftPct + faceBox.widthPct / 2))
    : 50;
  const placeBelow = faceBox ? faceBox.topPct < 24 : false;
  const hudTop = faceBox
    ? placeBelow
      ? Math.min(86, faceBox.topPct + faceBox.heightPct + 2)
      : Math.max(4, faceBox.topPct - 1.5)
    : 10;

  const matchedMember =
    identifyState?.status === "matched" ? identifyState.data.member : null;
  const todayInfo =
    identifyState?.status === "matched"
      ? identifyState.data.today_status
      : null;

  const handleFaceDetectorClick = () => {
    if (mode === "enroll") {
      const snap = captureSnapshot();
      if (!snap || !activeStep) return;
      setCapturedFrames((prev) => ({ ...prev, [activeStep.key]: snap }));
      if (stepIdx < ENROLL_STEPS.length - 1) setStepIdx((i) => i + 1);
      return;
    }
    const snap = captureSnapshot();
    if (!snap) return;
    const nextAction = todayInfo?.state === "checked_in" ? "check_out" : "auto";
    onCaptureAttendance?.({
      image_base64: snap,
      liveness_verified_client: mediapipeActive ? blinkDetected : true,
      action: nextAction,
    });
  };

  return (
    <Paper
      elevation={0}
      sx={{
        width: "100%",
        p: { xs: 1.5, sm: 2.5, md: 3 },
        borderRadius: '6px',
        border: "1px solid rgba(34, 211, 238, 0.35)",
        background:
          "linear-gradient(135deg, rgba(4, 16, 46, 0.85) 0%, rgba(11, 15, 54, 0.82) 100%)",
      }}
    >
      {/* Top Bar matching uploaded reference image */}
      <Stack
        direction="row"
        flexWrap="wrap"
        alignItems="center"
        justifyContent="space-between"
        gap={1}
        sx={{ mb: { xs: 1.5, sm: 2.5 } }}
      >
        <Chip
          icon={<Security sx={{ fontSize: 15 }} />}
          label={
            mediapipeActive ? "BIOMETRIC HUD ACTIVE" : "SERVER SCANNER ACTIVE"
          }
          size="small"
          sx={{
            bgcolor: "rgba(0, 229, 255, 0.12)",
            color: "#67e8f9",
            border: "1px solid rgba(0, 229, 255, 0.35)",
            fontWeight: 600,
          }}
        />
        <Typography
          variant="h5"
          sx={{
            fontWeight: 800,
            fontSize: { xs: "15px", sm: "1.35rem" },
            letterSpacing: { xs: "0.06em", sm: "0.14em" },
            background:
              "linear-gradient(90deg, #e0f2fe 0%, #00e5ff 50%, #818cf8 100%)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
            textAlign: "center",
          }}
        >
          {headerTitle}
        </Typography>
        {onBack ? (
          <Button
            size="small"
            variant="outlined"
            startIcon={<ArrowBack />}
            onClick={onBack}
            sx={{ borderColor: "rgba(148, 163, 184, 0.4)", color: "#e2e8f0" }}
          >
            Back
          </Button>
        ) : (
          <Box sx={{ width: 72, display: { xs: "none", sm: "block" } }} />
        )}
      </Stack>

      {cameraError ? (
        <Alert severity="error" sx={{ borderRadius: '6px' }}>
          {cameraError}
        </Alert>
      ) : (
        <div className="grid w-full gap-4 lg:grid-cols-12">
          {/* LEFT PANEL: Live Camera + Biometric Reticle + Moving AR Detail Card */}
          <div className="relative overflow-hidden rounded-md border border-cyan-400/35 bg-black shadow-[0_0_30px_rgba(0,229,255,0.14)] lg:col-span-7">
            <video
              ref={videoRef}
              playsInline
              muted
              className="aspect-[4/5] w-full -scale-x-100 object-cover sm:aspect-video"
            />
            <canvas ref={canvasRef} className="hidden" />

            {/* HUD Corner Brackets */}
            <div className="pointer-events-none absolute left-3 top-3 h-6 w-6 border-l-2 border-t-2 border-cyan-400" />
            <div className="pointer-events-none absolute right-3 top-3 h-6 w-6 border-r-2 border-t-2 border-cyan-400" />
            <div className="pointer-events-none absolute bottom-3 left-3 h-6 w-6 border-b-2 border-l-2 border-cyan-400" />
            <div className="pointer-events-none absolute bottom-3 right-3 h-6 w-6 border-b-2 border-r-2 border-cyan-400" />

            {/* Moving Face Box + Futuristic Reticle Ring */}
            {faceBox ? (
              <div
                className="pointer-events-none absolute transition-[left,top,width,height] duration-75 ease-out"
                style={{
                  left: `${faceBox.leftPct}%`,
                  top: `${faceBox.topPct}%`,
                  width: `${faceBox.widthPct}%`,
                  height: `${faceBox.heightPct}%`,
                }}
              >
                <div
                  className={`h-full w-full rounded-md border-2 ${
                    identifyState?.status === "matched"
                      ? "border-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.45)]"
                      : identifyState?.status === "unknown"
                        ? "border-rose-400 shadow-[0_0_20px_rgba(251,113,133,0.4)]"
                        : "border-cyan-400 shadow-[0_0_20px_rgba(0,229,255,0.4)]"
                  }`}
                />
                {/* Biometric Eye/Target Reticle like reference image */}
                <div className="hud-spin absolute right-[12%] top-[22%] h-14 w-14 rounded-md border-2 border-dashed border-cyan-300/80 shadow-[0_0_14px_rgba(0,229,255,0.5)]" />
              </div>
            ) : (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="hud-spin h-44 w-44 rounded-md border-2 border-dashed border-cyan-400/50" />
              </div>
            )}

            {/* Moving Floating AR Detail Card Directly Above Detected Face */}
            {showFloatingHud && (
              <div
                className="pointer-events-none absolute z-20 w-52 max-w-[88%] transition-[left,top] duration-75 ease-out sm:w-64"
                style={{
                  left: `${hudCenterX}%`,
                  top: `${hudTop}%`,
                  transform: placeBelow
                    ? "translate(-50%, 0%)"
                    : "translate(-50%, -100%)",
                }}
              >
                {identifyState?.status === "matched" && matchedMember ? (
                  <div className="rounded-md border border-cyan-400/70 bg-slate-950/90 px-3.5 py-2.5 shadow-[0_0_25px_rgba(0,229,255,0.35)] backdrop-blur-md">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-white">
                          {matchedMember.full_name}
                        </div>
                        <div className="truncate font-mono text-[10px] text-cyan-300">
                          {matchedMember.member_code}
                          {matchedMember.group_name
                            ? ` • ${matchedMember.group_name}`
                            : ""}
                        </div>
                      </div>
                      <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        {(identifyState.data.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                    {Object.entries(matchedMember.custom_data || {}).filter(
                      ([, v]) => v,
                    ).length > 0 && (
                      <div className="mt-1 truncate border-t border-slate-800 pt-1 text-[10px] text-slate-300">
                        {Object.entries(matchedMember.custom_data)
                          .filter(([, v]) => v)
                          .slice(0, 2)
                          .map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`)
                          .join(" • ")}
                      </div>
                    )}
                    <div className="mt-1 flex items-center justify-between text-[10px]">
                      <span className="font-semibold text-cyan-300">
                        {matchedMember.is_expired
                          ? `Expired (${matchedMember.valid_until})`
                          : todayInfo?.state === "checked_in"
                            ? `Checked In (${todayInfo.status}) • Ready for Check Out`
                            : todayInfo?.state === "checked_out"
                              ? `Checked Out (${todayInfo.duration_minutes ?? 0}m)`
                              : "Verified • Ready to Check In"}
                      </span>
                      <span className="text-slate-400">
                        {identifyState.data.matched_angle}
                      </span>
                    </div>
                  </div>
                ) : identifyState?.status === "unknown" ? (
                  <div className="rounded-md border border-rose-400/60 bg-slate-950/90 px-3 py-2 text-center backdrop-blur-md">
                    <div className="text-xs font-semibold text-rose-300">
                      Unrecognized Face
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Not enrolled in this organization
                    </div>
                  </div>
                ) : (
                  <div className="rounded-md border border-cyan-400/60 bg-slate-950/85 px-3 py-1.5 text-center backdrop-blur-md">
                    <div className="text-[11px] font-medium text-cyan-200">
                      Scanning &amp; Identifying...
                    </div>
                  </div>
                )}
              </div>
            )}

            {mode === "enroll" && activeStep && (
              <div className="absolute inset-x-2 bottom-2 rounded-md border border-cyan-400/30 bg-slate-950/85 px-2.5 py-1.5 backdrop-blur sm:inset-x-3 sm:bottom-3 sm:px-4 sm:py-2">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] sm:text-xs">
                  <span className="font-semibold text-cyan-300">
                    Angle {stepIdx + 1}/{ENROLL_STEPS.length}:{" "}
                    {activeStep.title}
                  </span>
                  <span className="text-slate-300">{activeStep.hint}</span>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT PANEL: Holographic Wireframe Scanner + Progress Bar + Face Detector Button */}
          <div className="glass-panel relative flex flex-col justify-between overflow-hidden rounded-md p-3.5 sm:p-5 lg:col-span-5">
            <div className="text-center text-[10px] font-bold tracking-[0.14em] text-cyan-200 sm:text-xs sm:tracking-[0.22em]">
              FACE RECOGNITION
            </div>

            {/* Wireframe Face Mesh + Horizontal Sweeping Laser Beam */}
            <div className="relative my-3 flex items-center justify-center rounded-md border border-cyan-500/20 bg-slate-950/55 py-4">
              <HolographicFaceMeshSVG />
              <div className="laser-beam pointer-events-none absolute inset-x-3 h-1 rounded-md bg-gradient-to-r from-transparent via-cyan-300 to-transparent shadow-[0_0_22px_5px_rgba(0,229,255,0.85)]" />
            </div>

            {/* Scanning XX% Bar matching image */}
            <div className="space-y-1.5">
              <LinearProgress
                variant="determinate"
                value={Math.min(100, scanPercent)}
                sx={{
                  height: 10,
                  borderRadius: '6px',
                  bgcolor: "rgba(15, 23, 42, 0.9)",
                  border: "1px solid rgba(34, 211, 238, 0.4)",
                  "& .MuiLinearProgress-bar": {
                    background:
                      "linear-gradient(90deg, #0284c7 0%, #00e5ff 65%, #e0f2fe 100%)",
                    boxShadow: "0 0 12px rgba(0, 229, 255, 0.8)",
                  },
                }}
              />
              <Typography
                align="center"
                variant="caption"
                sx={{ display: "block", color: "#bae6fd", fontWeight: 600 }}
              >
                scanning {scanPercent}%
              </Typography>
            </div>

            {mode === "enroll" ? (
              <Stack spacing={1.5} sx={{ mt: 2 }}>
                <div className="grid grid-cols-5 gap-1.5">
                  {ENROLL_STEPS.map((st, idx) => {
                    const img = capturedFrames[st.key];
                    return (
                      <button
                        key={st.key}
                        type="button"
                        onClick={() => setStepIdx(idx)}
                        className={`rounded-md border p-1 text-center text-[10px] capitalize transition ${
                          img
                            ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                            : idx === stepIdx
                              ? "border-cyan-400 bg-cyan-500/20 text-white"
                              : "border-slate-700 bg-slate-900/70 text-slate-400"
                        }`}
                      >
                        {st.key}
                      </button>
                    );
                  })}
                </div>
                <Stack direction="row" spacing={1}>
                  <Button
                    fullWidth
                    variant="outlined"
                    startIcon={<CameraAlt />}
                    disabled={!cameraReady}
                    onClick={handleFaceDetectorClick}
                    sx={{
                      borderColor: "rgba(0, 229, 255, 0.5)",
                      color: "#67e8f9",
                    }}
                  >
                    Face Detector ({activeStep?.key})
                  </Button>
                  <Button
                    variant="outlined"
                    onClick={() => {
                      setCapturedFrames({});
                      setStepIdx(0);
                    }}
                    sx={{
                      minWidth: 44,
                      borderColor: "rgba(148,163,184,0.4)",
                      color: "#cbd5e1",
                    }}
                  >
                    <Refresh fontSize="small" />
                  </Button>
                </Stack>
                <Button
                  fullWidth
                  variant="contained"
                  disabled={capturedCount < 1 || submitting}
                  onClick={() =>
                    onCompleteEnroll?.(
                      Object.entries(capturedFrames).map(
                        ([angle_label, image_base64]) => ({
                          angle_label,
                          image_base64,
                        }),
                      ),
                    )
                  }
                >
                  {submitting
                    ? "Saving 512-d Embeddings..."
                    : `Save Multi-Angle Profile (${capturedCount}/${ENROLL_STEPS.length})`}
                </Button>
              </Stack>
            ) : (
              <Stack spacing={1.5} sx={{ mt: 2 }}>
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                >
                  <Chip
                    size="small"
                    icon={<Visibility sx={{ fontSize: 15 }} />}
                    label={
                      blinkDetected
                        ? "Liveness Verified"
                        : mediapipeActive
                          ? "Blink to Verify"
                          : "Fallback Liveness"
                    }
                    color={
                      blinkDetected || !mediapipeActive ? "success" : "warning"
                    }
                    variant="outlined"
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        size="small"
                        checked={autoMarkOnBlink}
                        onChange={(e) => setAutoMarkOnBlink(e.target.checked)}
                      />
                    }
                    label={<Typography variant="caption">Auto-Mark</Typography>}
                    sx={{ m: 0 }}
                  />
                </Stack>

                <Stack direction="row" spacing={1}>
                  <Button
                    fullWidth
                    variant="contained"
                    startIcon={<FaceRetouchingNatural />}
                    disabled={
                      !cameraReady ||
                      submitting ||
                      (mediapipeActive && !blinkDetected)
                    }
                    onClick={handleFaceDetectorClick}
                    sx={{
                      py: 1.1,
                      border: "1px solid rgba(0, 229, 255, 0.7)",
                      boxShadow: "0 0 18px rgba(0, 229, 255, 0.35)",
                    }}
                  >
                    {submitting
                      ? "Verifying..."
                      : todayInfo?.state === "checked_in"
                        ? "Check Out Now"
                        : todayInfo?.state === "not_marked" ||
                            todayInfo?.state === "checked_out"
                          ? "Check In Now"
                          : "Face Detector"}
                  </Button>
                  {mediapipeActive && !blinkDetected && (
                    <Button
                      variant="outlined"
                      size="small"
                      startIcon={<CheckCircle />}
                      onClick={() => setBlinkDetected(true)}
                      sx={{
                        borderColor: "rgba(148,163,184,0.4)",
                        color: "#cbd5e1",
                      }}
                    >
                      Verify
                    </Button>
                  )}
                </Stack>
              </Stack>
            )}
          </div>
        </div>
      )}

      <Typography
        align="center"
        variant="caption"
        className="mobile-subheading"
        sx={{
          display: "block",
          mt: { xs: 1.5, sm: 2 },
          color: "#67e8f9",
          letterSpacing: { xs: "0.04em", sm: "0.08em" },
          fontSize: { xs: "10px", sm: "0.75rem" },
          fontWeight: 600,
          overflowWrap: "anywhere",
        }}
      >
        Frontal Face Detector &bull; Multi-Angle ArcFace 512-d &amp; Liveness
        HUD
      </Typography>
    </Paper>
  );
}
