import type { LucideIcon, LucideProps } from "lucide-react";

import { cn } from "@/lib/utils";

import * as M from "./marker-icons";

/**
 * Ícones de marcador com os mesmos nomes do lucide-react (26/11/2026). `scripts/lucide-to-marker.mjs` troca o import
 * só dos nomes que estão aqui; o resto continua vindo do lucide. Mesmo contrato do lucide (`size`, `className`,
 * `color`, `aria-*`); `strokeWidth` e `absoluteStrokeWidth` são ignorados porque o traço é parte do desenho.
 */
function fromMarker(Icon: (props: M.MarkerIconProps) => React.ReactElement, name: string): LucideIcon {
  function LucideMarkerIcon({ size = 24, strokeWidth, absoluteStrokeWidth, className, ...props }: LucideProps) {
    void strokeWidth;
    void absoluteStrokeWidth;
    return <Icon {...(props as M.MarkerIconProps)} size={size} className={cn("lucide", className)} />;
  }
  LucideMarkerIcon.displayName = name;
  return LucideMarkerIcon as unknown as LucideIcon;
}

export const Search = fromMarker(M.MagnifierIcon, "Search");
export const ArrowRight = fromMarker(M.ArrowRightIcon, "ArrowRight");
export const ArrowLeft = fromMarker(M.ArrowLeftIcon, "ArrowLeft");
export const ArrowUp = fromMarker(M.ArrowUpIcon, "ArrowUp");
export const ArrowDown = fromMarker(M.ArrowDownIcon, "ArrowDown");
export const ArrowUpRight = fromMarker(M.ArrowUpRightIcon, "ArrowUpRight");
export const Check = fromMarker(M.CheckIcon, "Check");
export const Plus = fromMarker(M.PlusIcon, "Plus");
export const X = fromMarker(M.XIcon, "X");
export const ChevronDown = fromMarker(M.ChevronDownIcon, "ChevronDown");
export const ChevronRight = fromMarker(M.ChevronRightIcon, "ChevronRight");
export const ChevronLeft = fromMarker(M.ChevronLeftIcon, "ChevronLeft");
export const ChevronUp = fromMarker(M.ChevronUpIcon, "ChevronUp");
export const Sparkles = fromMarker(M.SparkleIcon, "Sparkles");
export const Sparkle = fromMarker(M.SparkleIcon, "Sparkle");
export const ShieldCheck = fromMarker(M.ShieldCheckIcon, "ShieldCheck");
export const ShieldAlert = fromMarker(M.ShieldAlertIcon, "ShieldAlert");
export const CheckCircle = fromMarker(M.CheckCircleIcon, "CheckCircle");
export const CheckCircle2 = fromMarker(M.CheckCircleIcon, "CheckCircle2");
export const CircleCheck = fromMarker(M.CheckCircleIcon, "CircleCheck");
export const CircleCheckBig = fromMarker(M.CheckCircleIcon, "CircleCheckBig");
export const XCircle = fromMarker(M.XCircleIcon, "XCircle");
export const CircleX = fromMarker(M.XCircleIcon, "CircleX");
export const MessageCircle = fromMarker(M.ChatCircleIcon, "MessageCircle");
export const MessageSquare = fromMarker(M.MessageSquareIcon, "MessageSquare");
export const MessageSquareText = fromMarker(M.MessageSquareIcon, "MessageSquareText");
export const Clock = fromMarker(M.ClockIcon, "Clock");
export const Clock3 = fromMarker(M.ClockIcon, "Clock3");
export const Info = fromMarker(M.InfoIcon, "Info");
export const Flag = fromMarker(M.FlagIcon, "Flag");
export const Trash = fromMarker(M.TrashIcon, "Trash");
export const Trash2 = fromMarker(M.TrashIcon, "Trash2");
export const Zap = fromMarker(M.ZapIcon, "Zap");
export const Users = fromMarker(M.UsersIcon, "Users");
export const User = fromMarker(M.UserIcon, "User");
export const UserRound = fromMarker(M.UserIcon, "UserRound");
export const UserPlus = fromMarker(M.UserPlusIcon, "UserPlus");
export const UserCheck = fromMarker(M.UserCheckIcon, "UserCheck");
export const UserRoundCheck = fromMarker(M.UserCheckIcon, "UserRoundCheck");
export const CircleUser = fromMarker(M.UserCircleIcon, "CircleUser");
export const Phone = fromMarker(M.PhoneIcon, "Phone");
export const Smartphone = fromMarker(M.SmartphoneIcon, "Smartphone");
export const FileText = fromMarker(M.FileTextIcon, "FileText");
export const Download = fromMarker(M.DownloadIcon, "Download");
export const Copy = fromMarker(M.CopyIcon, "Copy");
export const Calendar = fromMarker(M.CalendarIcon, "Calendar");
export const CalendarDays = fromMarker(M.CalendarIcon, "CalendarDays");
export const RefreshCw = fromMarker(M.RefreshIcon, "RefreshCw");
export const RotateCcw = fromMarker(M.RotateCcwIcon, "RotateCcw");
export const Building = fromMarker(M.BuildingIcon, "Building");
export const Building2 = fromMarker(M.BuildingIcon, "Building2");
export const AlertTriangle = fromMarker(M.WarningIcon, "AlertTriangle");
export const TriangleAlert = fromMarker(M.WarningIcon, "TriangleAlert");
export const AlertCircle = fromMarker(M.WarningCircleIcon, "AlertCircle");
export const CircleAlert = fromMarker(M.WarningCircleIcon, "CircleAlert");
export const Send = fromMarker(M.SendIcon, "Send");
export const Play = fromMarker(M.PlayIcon, "Play");
export const Tag = fromMarker(M.TagIcon, "Tag");
export const MoreHorizontal = fromMarker(M.DotsIcon, "MoreHorizontal");
export const Ellipsis = fromMarker(M.DotsIcon, "Ellipsis");
export const Mail = fromMarker(M.MailIcon, "Mail");
export const Link = fromMarker(M.LinkIcon, "Link");
export const Link2 = fromMarker(M.LinkIcon, "Link2");
export const Inbox = fromMarker(M.InboxIcon, "Inbox");
export const Activity = fromMarker(M.ActivityIcon, "Activity");
export const Wallet = fromMarker(M.WalletIcon, "Wallet");
export const SlidersHorizontal = fromMarker(M.SlidersIcon, "SlidersHorizontal");
export const Sliders = fromMarker(M.SlidersIcon, "Sliders");
export const Settings2 = fromMarker(M.SlidersIcon, "Settings2");
export const Settings = fromMarker(M.GearIcon, "Settings");
export const Pencil = fromMarker(M.PencilIcon, "Pencil");
export const MapPin = fromMarker(M.MapPinIcon, "MapPin");
export const LogOut = fromMarker(M.SignOutIcon, "LogOut");
export const Lock = fromMarker(M.LockIcon, "Lock");
export const Eye = fromMarker(M.EyeIcon, "Eye");
export const Trophy = fromMarker(M.TrophyIcon, "Trophy");
export const House = fromMarker(M.HouseIcon, "House");
export const Home = fromMarker(M.HouseIcon, "Home");
export const Lightbulb = fromMarker(M.LightbulbIcon, "Lightbulb");
export const Megaphone = fromMarker(M.MegaphoneIcon, "Megaphone");
export const Bell = fromMarker(M.BellIcon, "Bell");
export const Target = fromMarker(M.TargetIcon, "Target");
export const ListChecks = fromMarker(M.ListChecksIcon, "ListChecks");
export const LayoutGrid = fromMarker(M.SquaresFourIcon, "LayoutGrid");
export const TrendingUp = fromMarker(M.TrendUpIcon, "TrendingUp");
export const BarChart3 = fromMarker(M.ChartBarIcon, "BarChart3");
export const ChartColumn = fromMarker(M.ChartBarIcon, "ChartColumn");
export const Presentation = fromMarker(M.PresentationIcon, "Presentation");

export const Menu = fromMarker(M.MenuIcon, "Menu");
export const CircleHelp = fromMarker(M.HelpCircleIcon, "CircleHelp");
export const CircleQuestionMark = fromMarker(M.HelpCircleIcon, "CircleQuestionMark");
export const HelpCircle = fromMarker(M.HelpCircleIcon, "HelpCircle");
export const CircleDollarSign = fromMarker(M.BanknoteIcon, "CircleDollarSign");
export const MessagesSquare = fromMarker(M.MessageSquareIcon, "MessagesSquare");

// Aliases "…Icon" do lucide (usados pelo shadcn).
export {
  Search as SearchIcon, Check as CheckIcon, X as XIcon, Plus as PlusIcon, ChevronDown as ChevronDownIcon,
  ChevronRight as ChevronRightIcon, ChevronLeft as ChevronLeftIcon, ChevronUp as ChevronUpIcon,
  ArrowRight as ArrowRightIcon, ArrowLeft as ArrowLeftIcon, MoreHorizontal as MoreHorizontalIcon,
  Info as InfoIcon, Copy as CopyIcon, Trash2 as Trash2Icon, CircleCheck as CircleCheckIcon,
  TriangleAlert as TriangleAlertIcon, Calendar as CalendarIcon, Clock as ClockIcon,
};
