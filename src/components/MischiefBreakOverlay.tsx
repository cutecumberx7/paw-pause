import { MousePointer2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PetProfile } from "../core/petLibrary";
import { formatTime, type PomodoroSnapshot } from "../core/pomodoroEngine";
import { PetCanvas } from "./PetCanvas";

interface StickyNote {
  id: number;
  text: string;
  subtext?: string;
  color: "yellow" | "coral" | "blue" | "mint";
  xPct: number;
  yPct: number;
  rotate: number;
}

interface MischiefBreakOverlayProps {
  pet: PetProfile;
  snapshot: PomodoroSnapshot;
  canSnooze: boolean;
  onCompleteBreak: () => void;
  onSnooze: () => void;
  onEmergencyEscape: () => void;
}

const NOTE_PRESETS: Array<Omit<StickyNote, "id">> = [
  {
    text: "别卷了\n喝口水 💧",
    color: "yellow",
    xPct: 24,
    yPct: 34,
    rotate: -7,
  },
  {
    text: "颈椎 ⚠️\n警告",
    color: "coral",
    xPct: 19,
    yPct: 66,
    rotate: 6,
  },
  {
    text: "该休息啦！",
    subtext: "远眺 20 秒护护眼",
    color: "blue",
    xPct: 37,
    yPct: 72,
    rotate: -5,
  },
  {
    text: "起来伸个\n大懒腰～",
    color: "mint",
    xPct: 74,
    yPct: 30,
    rotate: 8,
  },
];

export function MischiefBreakOverlay({
  pet,
  snapshot,
  canSnooze,
  onCompleteBreak,
  onSnooze,
  onEmergencyEscape,
}: MischiefBreakOverlayProps) {
  const [notes, setNotes] = useState<StickyNote[]>([]);
  const [petPos, setPetPos] = useState({ x: 64, y: 56 }); // % coordinates
  const [facingLeft, setFacingLeft] = useState(true);
  const [caughtCursor, setCaughtCursor] = useState(false);
  const [dismissedCount, setDismissedCount] = useState(0);
  const cursorPctRef = useRef({ x: 46, y: 48 });

  // Staggered sticky-note spawn matching Image 5 playful desk chaos
  useEffect(() => {
    const timers = NOTE_PRESETS.map((preset, idx) =>
      window.setTimeout(() => {
        setNotes((prev) => [
          ...prev,
          { ...preset, id: Date.now() + idx * 37 },
        ]);
      }, 240 + idx * 520)
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  // Track user's cursor smoothly and let the mischievous pet chase it!
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      cursorPctRef.current = {
        x: (e.clientX / w) * 100,
        y: (e.clientY / h) * 100,
      };
    };
    window.addEventListener("mousemove", onMouseMove);

    let rafId = 0;
    const step = () => {
      setPetPos((prev) => {
        const target = cursorPctRef.current;
        const dx = target.x - prev.x;
        const dy = target.y - prev.y;
        const dist = Math.hypot(dx, dy);

        if (Math.abs(dx) > 1.2) {
          setFacingLeft(dx < 0);
        }
        setCaughtCursor(dist < 11);

        if (dist < 4.5) return prev;
        const speed = Math.min(0.85, dist * 0.045);
        return {
          x: Math.max(10, Math.min(90, prev.x + (dx / dist) * speed)),
          y: Math.max(18, Math.min(82, prev.y + (dy / dist) * speed)),
        };
      });
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);

    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      cancelAnimationFrame(rafId);
    };
  }, []);

  // Esc instant escape safety guarantee
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onEmergencyEscape();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onEmergencyEscape]);

  const dismissNote = (id: number) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
    setDismissedCount((c) => c + 1);
  };

  const spawnExtraNote = () => {
    const pool = [
      "别拍啦，快去喝水！",
      "再写代码发际线要后移啦",
      "本宠命令你站起来 1 分钟！",
      "颈椎说它想放假！",
    ];
    const colors: StickyNote["color"][] = ["yellow", "coral", "blue", "mint"];
    setNotes((prev) => [
      ...prev.slice(-6),
      {
        id: Date.now() + Math.random(),
        text: pool[Math.floor(Math.random() * pool.length)],
        color: colors[Math.floor(Math.random() * colors.length)],
        xPct: 16 + Math.random() * 64,
        yPct: 24 + Math.random() * 52,
        rotate: Math.round((Math.random() - 0.5) * 20),
      },
    ]);
  };

  return (
    <div className="mischief-root">
      {/* Top status badge matching Image 5 right panel */}
      <div className="mischief-top-bar">
        <div className="mode-pill-white">Mode 2 · 捣蛋抢鼠标</div>
        <div className="mischief-alert-pill">
          <span>
            {caughtCursor
              ? `鼠标已被 ${pet.name} 叼住 💢`
              : `${pet.name} 正在满屏追你的鼠标 💢`}
          </span>
        </div>
      </div>

      {/* Colorful tactile pastel sticky notes */}
      {notes.map((note) => (
        <div
          key={note.id}
          className={`sticky-note note-${note.color}`}
          style={{
            left: `${note.xPct}%`,
            top: `${note.yPct}%`,
            transform: `translate(-50%, -50%) rotate(${note.rotate}deg)`,
          }}
          onClick={() => dismissNote(note.id)}
          title="点击拍飞这张便签"
        >
          <button
            className="note-close"
            aria-label="拍飞便签"
            onClick={(e) => {
              e.stopPropagation();
              dismissNote(note.id);
            }}
          >
            <X size={13} />
          </button>
          <div className="note-text">{note.text}</div>
          {note.subtext && <div className="note-sub">{note.subtext}</div>}
        </div>
      ))}

      {/* Chasing mischievous pet with decoy grabbed cursor */}
      <div
        className="mischief-pet-actor"
        style={{
          left: `${petPos.x}%`,
          top: `${petPos.y}%`,
        }}
      >
        <div className={`mischief-cursor-prop ${caughtCursor ? "tugging" : ""}`}>
          <MousePointer2 size={30} strokeWidth={2.4} />
        </div>
        <div
          style={{
            transform: facingLeft ? "scaleX(1)" : "scaleX(-1)",
            transition: "transform 0.16s ease",
          }}
        >
          <PetCanvas
            pet={pet}
            phase={snapshot.phase}
            escalationLevel={snapshot.escalationLevel}
            size={240}
            onPetClick={spawnExtraNote}
          />
        </div>
      </div>

      {/* Bottom control & Esc escape pill */}
      <div className="mischief-bottom-dock">
        <div className="mischief-esc-pill">
          按 Esc 退出 ({formatTime(snapshot.remainingSeconds)}) · 已拍飞 {dismissedCount} 张便签
        </div>
        <div className="mischief-btn-group">
          <button className="glass-action-btn primary" onClick={onCompleteBreak}>
            我已起身休息
          </button>
          {canSnooze && (
            <button className="glass-action-btn" onClick={onSnooze}>
              再肝一会儿
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
