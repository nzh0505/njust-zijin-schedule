import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Loader2,
  MapPin,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CampusId, Course } from '../types';
import {
  NANJING_MAP_HEIGHT,
  NANJING_MAP_WIDTH,
  XIAOLINGWEI_LANDMARKS,
} from '../data/campusMapData';
import { ThemeConfig } from '../data/njustData';

interface CampusMapViewProps {
  theme: ThemeConfig;
  defaultCampus: CampusId;
  courses: Course[];
  currentWeek: number;
  focusedLandmarkId?: string | null;
  focusedRoomLabel?: string | null;
  onClearFocus: () => void;
}

// Calibrated GPS bounds of the official NJUST Nanjing Campus map (762 x 1024)
const NJUST_BOUNDS = {
  north: 32.0350,
  south: 32.0224,
  west: 118.8498,
  east: 118.8652,
  centerLat: 32.0285,
  centerLng: 118.8572,
};

function gpsToMapXY(lat: number, lng: number) {
  const x = ((lng - NJUST_BOUNDS.west) / (NJUST_BOUNDS.east - NJUST_BOUNDS.west)) * NANJING_MAP_WIDTH;
  const y = ((NJUST_BOUNDS.north - lat) / (NJUST_BOUNDS.north - NJUST_BOUNDS.south)) * NANJING_MAP_HEIGHT;
  const inside = x >= 10 && x <= NANJING_MAP_WIDTH - 10 && y >= 10 && y <= NANJING_MAP_HEIGHT - 10;
  return { x, y, inside };
}

function distanceKmToCampus(lat: number, lng: number) {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat - NJUST_BOUNDS.centerLat);
  const dLng = toRad(lng - NJUST_BOUNDS.centerLng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(NJUST_BOUNDS.centerLat)) *
      Math.cos(toRad(lat)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const CampusMapView: React.FC<CampusMapViewProps> = ({
  theme,
  focusedLandmarkId,
  focusedRoomLabel,
  onClearFocus,
}) => {
  const [zoom, setZoom] = useState<number>(1.0);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [locating, setLocating] = useState(false);
  const [userPos, setUserPos] = useState<{
    x: number;
    y: number;
    inside: boolean;
    accuracy: number;
    distanceKm: number;
  } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef({
    dragging: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    pinchStartDist: 0,
    pinchStartZoom: 1,
  });

  const focusedLandmark = focusedLandmarkId
    ? XIAOLINGWEI_LANDMARKS.find((l) => l.id === focusedLandmarkId)
    : undefined;

  const centerOnPoint = (px: number, py: number, targetZoom = 1.9) => {
    setZoom(targetZoom);
    const box = containerRef.current?.getBoundingClientRect();
    if (box) {
      const scaleFit = Math.min(box.width / NANJING_MAP_WIDTH, box.height / NANJING_MAP_HEIGHT);
      const dx = (NANJING_MAP_WIDTH / 2 - px) * scaleFit * targetZoom;
      const dy = (NANJING_MAP_HEIGHT / 2 - py) * scaleFit * targetZoom;
      setOffset({
        x: Math.max(-480, Math.min(480, dx)),
        y: Math.max(-560, Math.min(560, dy)),
      });
    } else {
      setOffset({ x: 0, y: 0 });
    }
  };

  // Focus gently ONLY when user jumped here from a course card
  useEffect(() => {
    if (focusedLandmark) {
      centerOnPoint(focusedLandmark.x, focusedLandmark.y, 1.85);
    } else {
      setZoom(1.0);
      setOffset({ x: 0, y: 0 });
    }
  }, [focusedLandmark]);

  // Clean up GPS watcher on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setGpsStatus('当前设备不支持 GPS 定位');
      return;
    }

    setLocating(true);
    setGpsStatus('正在获取精准定位...');

    const onPos = (pos: GeolocationPosition, recenter: boolean) => {
      const { latitude, longitude, accuracy } = pos.coords;
      const mapped = gpsToMapXY(latitude, longitude);
      const distKm = distanceKmToCampus(latitude, longitude);
      setUserPos({
        x: mapped.x,
        y: mapped.y,
        inside: mapped.inside,
        accuracy: Math.round(accuracy),
        distanceKm: distKm,
      });
      setLocating(false);

      if (mapped.inside) {
        setGpsStatus(`已定位 · 精度约 ${Math.round(accuracy)} 米`);
        if (recenter) centerOnPoint(mapped.x, mapped.y, 2.0);
      } else {
        setGpsStatus(`当前位于校外（距南理工南京校区约 ${distKm.toFixed(1)} km）`);
      }
    };

    const onErr = (err: GeolocationPositionError) => {
      setLocating(false);
      if (err.code === err.PERMISSION_DENIED) {
        setGpsStatus('未授予位置权限，请在手机/浏览器设置中允许定位');
      } else if (err.code === err.TIMEOUT) {
        setGpsStatus('定位超时，请在室外或开启高精度 GPS 后重试');
      } else {
        setGpsStatus('暂时无法获取当前位置');
      }
    };

    navigator.geolocation.getCurrentPosition(
      (pos) => onPos(pos, true),
      onErr,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );

    if (watchIdRef.current === null) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => onPos(pos, false),
        () => {},
        { enableHighAccuracy: true, maximumAge: 5000 }
      );
    }
  };

  const resetView = () => {
    setZoom(1.0);
    setOffset({ x: 0, y: 0 });
  };

  // Pinch-to-zoom & drag-to-pan
  const handlePointerDown = (e: React.PointerEvent) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 1) {
      gestureRef.current.dragging = true;
      gestureRef.current.startX = e.clientX;
      gestureRef.current.startY = e.clientY;
      gestureRef.current.origX = offset.x;
      gestureRef.current.origY = offset.y;
    } else if (pointersRef.current.size === 2) {
      gestureRef.current.dragging = false;
      const pts = Array.from(pointersRef.current.values());
      gestureRef.current.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      gestureRef.current.pinchStartZoom = zoom;
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (gestureRef.current.pinchStartDist > 10) {
        const nextZoom = Math.max(
          1.0,
          Math.min(3.5, gestureRef.current.pinchStartZoom * (dist / gestureRef.current.pinchStartDist))
        );
        setZoom(Number(nextZoom.toFixed(2)));
      }
      return;
    }

    if (gestureRef.current.dragging) {
      const dx = e.clientX - gestureRef.current.startX;
      const dy = e.clientY - gestureRef.current.startY;
      setOffset({
        x: Math.max(-520, Math.min(520, gestureRef.current.origX + dx)),
        y: Math.max(-620, Math.min(620, gestureRef.current.origY + dy)),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) gestureRef.current.pinchStartDist = 0;
    if (pointersRef.current.size === 0) gestureRef.current.dragging = false;
  };

  const handleWheel = (e: React.WheelEvent) => {
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setZoom((z) => {
      const next = Math.max(1.0, Math.min(3.5, Number((z + delta).toFixed(2))));
      if (next === 1.0) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  return (
    <div className="flex flex-col h-full relative" style={{ backgroundColor: theme.isDark ? '#0D101B' : '#F4F6F3' }}>
      {/* Minimalist Slim Header */}
      <div
        className="px-4 pb-2.5 text-white shrink-0 flex items-center justify-between"
        style={{ background: theme.primaryGradient, paddingTop: 'calc(var(--safe-top) + 10px)' }}
      >
        <h1 className="text-base font-bold tracking-tight">南京理工大学校园地图</h1>
        <span className="text-[11px] text-white/80">双指缩放 · 拖拽查看</span>
      </div>

      {/* Full-Screen Unobstructed Official Map Canvas */}
      <div
        ref={containerRef}
        className="relative flex-1 min-h-0 overflow-hidden select-none touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
        onDoubleClick={() => {
          if (zoom > 1.2) resetView();
          else setZoom(2.0);
        }}
      >
        {/* Optional Floating Classroom Target Chip (ONLY when jumped from Schedule) */}
        {focusedLandmark && (
          <div className="absolute top-3 left-3 right-14 z-20 flex items-center pointer-events-auto">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-purple-900/90 text-white text-xs font-semibold shadow-lg backdrop-blur-md">
              <MapPin className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate">
                {focusedRoomLabel || focusedLandmark.shortName} · {focusedLandmark.name}
              </span>
              <button
                onClick={() => {
                  onClearFocus();
                  resetView();
                }}
                className="ml-1 p-0.5 rounded-full hover:bg-white/20"
                aria-label="清除目标标记"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Minimalist Floating GPS Status Pill (ONLY shown after user taps Locate) */}
        {gpsStatus && (
          <div className="absolute bottom-4 left-3 right-16 z-20 pointer-events-auto">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/85 text-white text-[11px] font-medium shadow-lg backdrop-blur-md max-w-full">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  userPos?.inside ? 'bg-blue-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              <span className="truncate">{gpsStatus}</span>
              <button
                onClick={() => setGpsStatus(null)}
                className="ml-1 opacity-75 hover:opacity-100 shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Minimalist Floating Controls (Bottom-Right) */}
        <div className="absolute bottom-4 right-3 z-20 flex flex-col gap-2">
          <button
            onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.4).toFixed(2))))}
            className="w-10 h-10 rounded-full shadow-lg flex items-center justify-center border backdrop-blur-md active:scale-95 transition"
            style={{ backgroundColor: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
            title="放大"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() =>
              setZoom((z) => {
                const next = Math.max(1.0, Number((z - 0.4).toFixed(2)));
                if (next === 1.0) setOffset({ x: 0, y: 0 });
                return next;
              })
            }
            className="w-10 h-10 rounded-full shadow-lg flex items-center justify-center border backdrop-blur-md active:scale-95 transition"
            style={{ backgroundColor: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
            title="缩小"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            onClick={resetView}
            className="w-10 h-10 rounded-full shadow-lg flex items-center justify-center border backdrop-blur-md active:scale-95 transition"
            style={{ backgroundColor: theme.cardBg, borderColor: theme.border, color: theme.textPrimary }}
            title="完整全图"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            onClick={handleLocateMe}
            disabled={locating}
            className="w-11 h-11 rounded-full shadow-xl flex items-center justify-center text-white active:scale-95 transition"
            style={{ backgroundColor: '#2563EB' }}
            title="定位我在哪"
          >
            {locating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Crosshair className="w-5 h-5" />}
          </button>
        </div>

        {/* Pure Official Map SVG Canvas */}
        <svg
          viewBox={`0 0 ${NANJING_MAP_WIDTH} ${NANJING_MAP_HEIGHT}`}
          className="w-full h-full cursor-grab active:cursor-grabbing"
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
            transition: gestureRef.current.dragging ? 'none' : 'transform 0.2s ease-out',
          }}
        >
          <image
            href="./maps/njust-nanjing-map.jpg"
            x="0"
            y="0"
            width={NANJING_MAP_WIDTH}
            height={NANJING_MAP_HEIGHT}
            preserveAspectRatio="xMidYMid meet"
          />

          {/* Single Clean Classroom Target Pin (ONLY when jumped from Schedule) */}
          {focusedLandmark && (
            <g transform={`translate(${focusedLandmark.x}, ${focusedLandmark.y})`}>
              <circle r="24" fill="#7C3AED" opacity="0.28" className="animate-pulse-ring" />
              <circle r="10" fill="#7C3AED" stroke="#FFFFFF" strokeWidth="3" />
              <g transform="translate(0, -22)">
                <rect
                  x={-(focusedLandmark.shortName.length * 7 + 12)}
                  y="-11"
                  width={focusedLandmark.shortName.length * 14 + 24}
                  height="22"
                  rx="11"
                  fill="#5B2A86"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                <text y="3.5" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#FFFFFF">
                  {focusedLandmark.shortName}
                </text>
              </g>
            </g>
          )}

          {/* Real GPS "Where I Am" Pulsing Blue Dot */}
          {userPos && userPos.inside && (
            <g transform={`translate(${userPos.x}, ${userPos.y})`}>
              <circle r="28" fill="#3B82F6" opacity="0.22" className="animate-pulse-ring" />
              <circle r="14" fill="#3B82F6" opacity="0.26" />
              <circle r="8.5" fill="#2563EB" stroke="#FFFFFF" strokeWidth="3" />
              <g transform="translate(0, -20)">
                <rect x="-26" y="-10" width="52" height="19" rx="9.5" fill="#2563EB" stroke="#FFFFFF" strokeWidth="1.4" />
                <text y="3" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#FFFFFF">
                  我在这里
                </text>
              </g>
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};
