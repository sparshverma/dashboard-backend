import React from "react";
import {
  XMarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
  TrashIcon,
  SparklesIcon,
  SunIcon,
  MoonIcon,
  Squares2X2Icon,
  UsersIcon,
  ChartBarIcon,
  BuildingOfficeIcon,
  ChevronDownIcon,
  UserCircleIcon,
} from "@heroicons/react/24/outline";

type IconProps = React.SVGProps<SVGSVGElement> & {
  size?: number | string;
  strokeWidth?: number | string;
};

// ── Heroicons Wrappers ──

export function XMark({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <XMarkIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function ChevronLeft({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <ChevronLeftIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function ChevronRight({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <ChevronRightIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function Plus({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <PlusIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function Trash({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <TrashIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function Sparkles({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <SparklesIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function Sun({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <SunIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function Moon({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <MoonIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function LayoutDashboard({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <Squares2X2Icon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function UsersRound({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <UsersIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function BarChart3({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <ChartBarIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function Building2({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <BuildingOfficeIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function ChevronDown({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <ChevronDownIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

export function UserCircle2({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return <UserCircleIcon width={size} height={size} strokeWidth={strokeWidth} {...props} />;
}

// ── Custom SVGs (No equivalent in basic Heroicons v2 outline set) ──

export function Handshake({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={strokeWidth}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      width={size}
      height={size}
      {...props}
    >
      <path d="m11 17 2 2a1 1 0 0 0 1.4 0l4-4a1 1 0 0 0 0-1.4l-11-11a3 3 0 1 0-4.2 4.2L7 9" />
      <path d="m12 14 6.5 6.5a1 1 0 0 0 1.4 0l1.5-1.5a1 1 0 0 0 0-1.4L15 11" />
      <path d="m15 6 3.4-3.4a3 3 0 1 1 4.2 4.2L19 10" />
      <path d="m11 14-4-4" />
    </svg>
  );
}

export function UserSearch({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={size}
      height={size}
      {...props}
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <circle cx="19" cy="11" r="3" />
      <path d="m21 13-1.5-1.5" />
    </svg>
  );
}

export function ChevronDoubleLeft({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={size}
      height={size}
      {...props}
    >
      <path d="m18 17-5-5 5-5" />
      <path d="m11 17-5-5 5-5" />
    </svg>
  );
}

export function ChevronDoubleRight({ size = 24, strokeWidth = 1.5, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={size}
      height={size}
      {...props}
    >
      <path d="m6 17 5-5-5-5" />
      <path d="m13 17 5-5-5-5" />
    </svg>
  );
}
