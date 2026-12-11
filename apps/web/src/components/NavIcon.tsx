import React from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Bell,
  BookOpen,
  BookPlus,
  Building2,
  Calendar,
  ClipboardList,
  Compass,
  FileCheck2,
  FolderOpen,
  IdCard,
  LayoutGrid,
  Lightbulb,
  Megaphone,
  Settings2,
  ShieldCheck,
  SquarePlus,
  Upload,
  User,
  UserCheck,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { NavIconKey } from '@/lib/navigation';

/**
 * Canonical 1:1 navigation icon mapping enforced by docs/NOCTURNE_DESIGN_SYSTEM.md.
 * Every NavIconKey maps to a distinct Lucide icon so no two visible sidebar or
 * command-palette entries repeat the same glyph.
 */
const NAV_ICON_MAP: Record<NavIconKey, LucideIcon> = {
  dashboard: LayoutGrid,
  courses: BookOpen,
  enroll: BookPlus,
  assignments: FileCheck2,
  materials: FolderOpen,
  timetable: Calendar,
  groups: Users,
  requests: ArrowLeftRight,
  announcements: Megaphone,
  issues: AlertCircle,
  'class-rep': UserCheck,
  roster: ClipboardList,
  import: Upload,
  offering: SquarePlus,
  suggestions: Lightbulb,
  admin: Settings2,
  institution: Building2,
  planning: Compass,
  users: UserCog,
  claims: IdCard,
  policy: ShieldCheck,
  notifications: Bell,
  profile: User,
};

export function NavIcon({
  iconKey,
  size = 17,
  className,
}: {
  iconKey: NavIconKey;
  size?: number;
  className?: string;
}) {
  const Icon = NAV_ICON_MAP[iconKey];
  return <Icon size={size} strokeWidth={1.75} className={className} aria-hidden="true" />;
}
