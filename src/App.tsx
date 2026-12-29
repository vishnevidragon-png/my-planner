import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, CalendarCheck2, CheckCircle2, Circle, Clock3, LayoutDashboard, ListTodo, Plus, Search, Sparkles, Target, Trash2, X, LogOut, Mail, Lock, UserRound, Sun, Moon, AlarmClock, Bell, Settings, Smartphone, BellRing, Check, ChevronLeft, ChevronRight, CalendarRange, Columns3, FolderPlus, GripVertical, Link2, Pencil, MoreHorizontal, ListChecks, AlertTriangle, Wallet, ArrowDownCircle, ArrowUpCircle, PiggyBank, Palette, Archive, ChevronDown, RotateCcw } from "lucide-react";
import { supabase } from "./lib/supabase";
import type { User } from "@supabase/supabase-js";

type Task = { id: string; title: string; description: string; date: string; time: string; duration_minutes: number; category: string; priority: "Низкий" | "Средний" | "Высокий"; done: boolean; archivedAt: string | null; repeat_type: "none" | "daily" | "weekly" | "monthly"; repeat_interval: number; repeat_until: string | null };
type TaskSubtask = { id: string; task_id: string; user_id: string; title: string; done: boolean; position: number };
type WorkShift = { id: string; user_id: string; title: string; workplace: string; shift_date: string; start_time: string; end_date: string; end_time: string; break_minutes: number; pay_type: "none" | "hourly" | "per_shift"; hourly_rate: number | null; shift_rate: number | null; notes: string; series_id: string | null; series_pattern: "once" | "2/2" | "5/2" | "3/3" | "custom" };
type FinanceTransaction = { id:string; user_id:string; entry_type:"income"|"expense"; title:string; amount:number; category:string; transaction_date:string; status:"planned"|"actual"; is_paid:boolean; notes:string; source_shift_id:string|null; created_at:string };
type FinanceGoal = { id:string; user_id:string; title:string; target_amount:number; current_amount:number; target_date:string|null; category:string; notes:string; created_at:string };
const formatMoney = (amount:number) => new Intl.NumberFormat("ru-RU",{style:"currency",currency:"RUB",maximumFractionDigits:2}).format(amount || 0);

type BoardCard = { id: string; title: string; description: string; taskId?: string; dueDate?: string; dueTime?: string; assigneeId?: string; done?: boolean };
type BoardColumn = { id: string; title: string; cards: BoardCard[] };
type PlannerBoard = { id: string; ownerId: string; title: string; description: string; accent: string; columns: BoardColumn[] };
type BoardMember = { id: string; board_id: string; user_id: string | null; email: string; status: "pending" | "active" };
type NotificationPreferences = { in_app_enabled: boolean; email_enabled: boolean; push_enabled: boolean; google_calendar_enabled: boolean; default_reminder_minutes: number; time_zone: string };
type PlannerNotification = { id: string; title: string; body: string; notification_type: "reminder" | "overdue" | "system"; source_type: "task" | "board_card" | null; due_at: string | null; read_at: string | null; created_at: string };
const today = new Date().toLocaleDateString("en-CA");
const dateLabel = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
const toDateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const mondayStart = (d: Date) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12); x.setDate(x.getDate() - ((x.getDay()+6)%7)); return x; };
const formatDuration = (minutes: number) => minutes % 60 === 0 ? `${minutes / 60} ч` : minutes < 60 ? `${minutes} мин` : `${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
const taskEndTime = (time: string, duration: number) => { const [hours, minutes] = time.split(":").map(Number); const total = hours * 60 + minutes + duration; return `${String(Math.floor((total % 1440) / 60)).padStart(2,"0")}:${String(total % 60).padStart(2,"0")}${total >= 1440 ? " (+1 день)" : ""}`; };
const nextRepeatDate = (date: string, type: Task["repeat_type"], interval: number) => { const d = new Date(date + "T12:00:00"); if (type === "daily") d.setDate(d.getDate() + interval); else if (type === "weekly") d.setDate(d.getDate() + 7 * interval); else if (type === "monthly") { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + interval); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12).getDate(); d.setDate(Math.min(day, last)); } return toDateKey(d); };
const taskConflicts = (task: Task, allTasks: Task[]) => { if (task.done) return []; const start = new Date(`${task.date}T${task.time}:00`).getTime(); const end = start + task.duration_minutes * 60000; return allTasks.filter(other => { if (other.id === task.id || other.done) return false; const otherStart = new Date(`${other.date}T${other.time}:00`).getTime(); const otherEnd = otherStart + other.duration_minutes * 60000; return start < otherEnd && otherStart < end; }); };
const shiftInterval = (shift: Pick<WorkShift,"shift_date"|"start_time"|"end_date"|"end_time">) => ({ start:new Date(`${shift.shift_date}T${shift.start_time}:00`).getTime(), end:new Date(`${shift.end_date}T${shift.end_time}:00`).getTime() });
const intervalsOverlap = (a:{start:number;end:number},b:{start:number;end:number}) => a.start < b.end && b.start < a.end;


export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [workShifts, setWorkShifts] = useState<WorkShift[]>([]);
  const [financeTransactions, setFinanceTransactions] = useState<FinanceTransaction[]>([]);
  const [financeGoals, setFinanceGoals] = useState<FinanceGoal[]>([]);
  const [financeMonth, setFinanceMonth] = useState(today.slice(0,7));
  const [showFinanceForm, setShowFinanceForm] = useState(false);
  const [editingFinanceId, setEditingFinanceId] = useState("");
  const [financeType, setFinanceType] = useState<"income"|"expense">("expense");
  const [financeTitle, setFinanceTitle] = useState("");
  const [financeAmount, setFinanceAmount] = useState("");
  const [financeCategory, setFinanceCategory] = useState("Другое");
  const [financeDate, setFinanceDate] = useState(today);
  const [financeStatus, setFinanceStatus] = useState<"planned"|"actual">("actual");
  const [financePaid, setFinancePaid] = useState(true);
  const [financeNotes, setFinanceNotes] = useState("");
  const [financeSaving, setFinanceSaving] = useState(false);
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [goalTitle, setGoalTitle] = useState("");
  const [goalTargetAmount, setGoalTargetAmount] = useState("");
  const [goalCurrentAmount, setGoalCurrentAmount] = useState("0");
  const [goalDate, setGoalDate] = useState("");
  const [goalCategory, setGoalCategory] = useState("Накопления");
  const [goalNotes, setGoalNotes] = useState("");
  const [goalSaving, setGoalSaving] = useState(false);
  const [showShiftForm, setShowShiftForm] = useState(false);
  const [editingShiftId, setEditingShiftId] = useState("");
  const [shiftPattern, setShiftPattern] = useState<WorkShift["series_pattern"]>("once");
  const [shiftUntil, setShiftUntil] = useState(() => { const d=new Date(); d.setDate(d.getDate()+30); return toDateKey(d); });
  const [shiftCustomWork, setShiftCustomWork] = useState("2");
  const [shiftCustomRest, setShiftCustomRest] = useState("2");
  const [shiftTitle, setShiftTitle] = useState("Рабочая смена");
  const [shiftWorkplace, setShiftWorkplace] = useState("");
  const [shiftDate, setShiftDate] = useState(today);
  const [shiftStart, setShiftStart] = useState("09:00");
  const [shiftEnd, setShiftEnd] = useState("18:00");
  const [shiftBreak, setShiftBreak] = useState("60");
  const [shiftPayType, setShiftPayType] = useState<WorkShift["pay_type"]>("none");
  const [shiftHourlyRate, setShiftHourlyRate] = useState("");
  const [shiftRate, setShiftRate] = useState("");
  const [shiftNotes, setShiftNotes] = useState("");
  const [shiftSaving, setShiftSaving] = useState(false);
  const [subtasks, setSubtasks] = useState<TaskSubtask[]>([]);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [subtaskSaving, setSubtaskSaving] = useState(false);
  const [subtaskBusyId, setSubtaskBusyId] = useState("");
  const [calendarConnected, setCalendarConnected] = useState(false);
  const [calendarEmail, setCalendarEmail] = useState("");
  const [calendarBusy, setCalendarBusy] = useState(false);
  const [calendarMessage, setCalendarMessage] = useState("");
  const [syncedTaskIds, setSyncedTaskIds] = useState<string[]>([]);
  const [taskSyncingId, setTaskSyncingId] = useState("");
  const [taskSyncErrors, setTaskSyncErrors] = useState<Record<string, string>>({});
  const [active, setActive] = useState("Сегодня");
  const [expandedNav, setExpandedNav] = useState("");
  const [boardScope, setBoardScope] = useState<"personal" | "shared">("personal");
  const [financeView, setFinanceView] = useState<"overview" | "income" | "expenses" | "goals">("overview");
  const [showOnboardingWelcome, setShowOnboardingWelcome] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState<number | null>(null);
  const [onboardingGeometry, setOnboardingGeometry] = useState<{target:{left:number;top:number;width:number;height:number};panel:{left:number;top:number;width:number;height:number}} | null>(null);
  const onboardingPanelRef = useRef<HTMLElement | null>(null);
  const [showMobileMore, setShowMobileMore] = useState(false);
  const [calendarMode, setCalendarMode] = useState<"Месяц" | "Неделя" | "День">("Месяц");
  const [selectedDate, setSelectedDate] = useState(today);
  const [query, setQuery] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState("");
  const [editTaskTitle, setEditTaskTitle] = useState("");
  const [editTaskDescription, setEditTaskDescription] = useState("");
  const [description, setDescription] = useState("");
  const [editTaskDate, setEditTaskDate] = useState(today);
  const [editTaskTime, setEditTaskTime] = useState("12:00");
  const [editTaskDuration, setEditTaskDuration] = useState("30");
  const [editTaskCategory, setEditTaskCategory] = useState("Личное");
  const [editTaskPriority, setEditTaskPriority] = useState<Task["priority"]>("Средний");
  const [editRepeatType, setEditRepeatType] = useState<Task["repeat_type"]>("none");
  const [editRepeatInterval, setEditRepeatInterval] = useState("1");
  const [editRepeatUntil, setEditRepeatUntil] = useState("");
  const [editTaskSaving, setEditTaskSaving] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("12:00");
  const [durationMinutes, setDurationMinutes] = useState("");
  const [category, setCategory] = useState("Личное");
  const [priority, setPriority] = useState<Task["priority"]>("Средний");
  const [repeatType, setRepeatType] = useState<Task["repeat_type"]>("none");
  const [repeatInterval, setRepeatInterval] = useState("1");
  const [repeatUntil, setRepeatUntil] = useState("");
  const [scheduleHint, setScheduleHint] = useState("");
  const [filter, setFilter] = useState("Все");
  const [profileName, setProfileName] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">(() => (localStorage.getItem("my-planner-theme-v2") as "light" | "dark") || "dark");
  const [boards, setBoards] = useState<PlannerBoard[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState("");
  const [boardsLoading, setBoardsLoading] = useState(false);
  const [boardBusy, setBoardBusy] = useState(false);
  const [showBoardForm, setShowBoardForm] = useState(false);
  const [boardTitle, setBoardTitle] = useState("");
  const [boardDescription, setBoardDescription] = useState("");
  const [boardMembers, setBoardMembers] = useState<BoardMember[]>([]);
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteShareLink, setInviteShareLink] = useState("");
  const [showCardForm, setShowCardForm] = useState(false);
  const [cardColumnId, setCardColumnId] = useState("");
  const [cardTitle, setCardTitle] = useState("");
  const [cardDescription, setCardDescription] = useState("");
  const [cardTaskId, setCardTaskId] = useState("");
  const [cardDueDate, setCardDueDate] = useState("");
  const [cardDueTime, setCardDueTime] = useState("12:00");
  const [cardAssigneeId, setCardAssigneeId] = useState("");
  const [editingCardId, setEditingCardId] = useState("");
  const [draggedCardId, setDraggedCardId] = useState("");
  const [newColumnTitle, setNewColumnTitle] = useState("");
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>({ in_app_enabled:true, email_enabled:false, push_enabled:false, google_calendar_enabled:true, default_reminder_minutes:60, time_zone:Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" });
  const [notifications, setNotifications] = useState<PlannerNotification[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationSaving, setNotificationSaving] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState("");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("my-planner-theme-v2", theme);
  }, [theme]);

  useEffect(() => {
    if (!user) { setShowOnboardingWelcome(false); setOnboardingStep(null); return; }
    const completed = localStorage.getItem(`my-planner-onboarding-v2-${user.id}`) === "done";
    setShowOnboardingWelcome(!completed);
    setOnboardingStep(null);
  }, [user]);

  const finishOnboarding = () => {
    if (user) localStorage.setItem(`my-planner-onboarding-v2-${user.id}`, "done");
    setShowOnboardingWelcome(false);
    setOnboardingStep(null);
  };
  const startOnboarding = () => { setShowOnboardingWelcome(false); setOnboardingStep(0); setActive("Сегодня"); setShowMobileMore(false); };
  const onboardingSteps = [
    { section: "Сегодня", target: "today-overview", action: "Посмотри на приветствие и сводку дня. Здесь собраны главные события и быстрый обзор твоего дня.", title: "Это главный экран", description: "Здесь ты каждый день видишь, что запланировано и сколько дел ещё впереди. Начинай отсюда и возвращайся сюда в любой момент." },
    { section: "Все задачи", target: "task-add", action: "Нажми «Новая задача» — откроется форма, где можно записать дело.", title: "Добавим первую задачу", description: "Укажи название, дату и время. При необходимости добавь описание, длительность, приоритет и подзадачи. Нажми «Сохранить» — задача появится в списке." },
    { section: "Календарь", target: "calendar-view", action: "Посмотри на календарь. Нажми «Неделя» или «День», чтобы изменить вид.", title: "Здесь живёт твоё расписание", description: "Задачи и рабочие смены отображаются вместе. Переключайся между месяцем, неделей и днём, чтобы видеть, когда ты свободен(на)." },
    { section: "Мои смены", target: "shift-add", action: "Нажми «Добавить смену», чтобы внести рабочий график.", title: "Запланируй рабочие смены", description: "Укажи место работы, начало и конец смены, перерыв и оплату. Если график повторяется, выбери подходящий шаблон — например, 2/2." },
    { section: "Финансы", target: "finance-add", action: "Нажми «Операция», чтобы добавить доход или расход. Кнопка «Цель» поможет запланировать накопления.", title: "Следи за финансами", description: "Записывай доходы и расходы, отмечай плановые и фактические суммы. Вверху увидишь итоги за выбранный месяц." },
    { section: "Доски", target: "boards-create", action: "Нажми «Создать доску», чтобы завести проект или общее пространство.", title: "Планируй вместе с другими", description: "На доске можно создавать карточки, назначать ответственных, ставить сроки и приглашать участников. Это удобно для общих проектов." },
    { section: "Настройки", target: "settings-appearance", action: "Выбери светлую или тёмную тему.", title: "Настройки под тебя", description: "Здесь можно изменить оформление My Planner. Настройки напоминаний находятся ниже." },
    { section: "Настройки", target: "reminders-settings", action: "Посмотри, какие способы напоминаний доступны сейчас.", title: "Настрой напоминания", description: "Внутренние уведомления и Google Calendar можно настроить здесь. Почта и Push появятся позже — мы сообщим, когда они станут доступны." }
  ];
  const goToOnboardingStep = (step: number) => {
    const safeStep = Math.max(0, Math.min(step, onboardingSteps.length - 1));
    setOnboardingStep(safeStep);
    setActive(onboardingSteps[safeStep].section);
    setShowMobileMore(false);
  };
  useEffect(() => {
    if (onboardingStep === null) { setOnboardingGeometry(null); return; }
    const step = onboardingSteps[onboardingStep];
    const targetElement = document.querySelector<HTMLElement>(`[data-onboarding-target="${step.target}"]`);
    targetElement?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    let frame = 0;
    const update = () => {
      const target = document.querySelector<HTMLElement>(`[data-onboarding-target="${step.target}"]`);
      const panel = onboardingPanelRef.current;
      if (!target || !panel) { setOnboardingGeometry(null); return; }
      const targetRect = target.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      setOnboardingGeometry({
        target: { left: targetRect.left, top: targetRect.top, width: targetRect.width, height: targetRect.height },
        panel: { left: panelRect.left, top: panelRect.top, width: panelRect.width, height: panelRect.height }
      });
    };
    frame = window.requestAnimationFrame(update);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [onboardingStep, active, showOnboardingWelcome]);

  useEffect(() => {
    const inviteToken = new URLSearchParams(window.location.search).get("invite");
    if (inviteToken) sessionStorage.setItem("my-planner-invite-token", inviteToken);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) setAuthError(error.message);
      setUser(data.session?.user ?? null);
      setAuthLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setAuthError("");
      setAuthMessage("");
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) { setTasks([]); setSubtasks([]); setWorkShifts([]); setFinanceTransactions([]); setFinanceGoals([]); setProfileName(""); return; }
    let activeRequest = true;
    setLoadingTasks(true);
    const load = async () => {
      const [{ data, error }, { data: profile }, { data: subtaskRows, error: subtaskError }, { data: shiftRows, error: shiftError }, { data: financeRows, error: financeError }, { data: goalRows, error: goalError }] = await Promise.all([
        supabase.from("tasks").select("*").eq("user_id", user.id).order("task_date").order("task_time"),
        supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
        supabase.from("task_subtasks").select("*").eq("user_id", user.id).order("position").order("created_at"),
        supabase.from("work_shifts").select("*").eq("user_id", user.id).order("shift_date").order("start_time"),
        supabase.from("finance_transactions").select("*").eq("user_id", user.id).order("transaction_date", { ascending:false }).order("created_at", { ascending:false }),
        supabase.from("finance_goals").select("*").eq("user_id", user.id).order("created_at", { ascending:false })
      ]);
      if (!activeRequest) return;
      if (error) {
        setTasks([]);
        setAuthError("Не удалось загрузить задачи из базы: " + error.message);
      } else {
        setTasks((data ?? []).map((t: any) => ({ id: t.id, title: t.title, description: t.description || "", date: t.task_date, time: String(t.task_time).slice(0,5), duration_minutes: Number(t.duration_minutes) || 30, category: t.category, priority: t.priority, done: t.done, archivedAt: t.archived_at || null, repeat_type: t.repeat_type || "none", repeat_interval: Number(t.repeat_interval) || 1, repeat_until: t.repeat_until || null })));
      }
      if (subtaskError) {
        setSubtasks([]);
        setAuthError("Не удалось загрузить подзадачи: " + subtaskError.message);
      } else {
        setSubtasks((subtaskRows ?? []).map((s: any) => ({ id: s.id, task_id: s.task_id, user_id: s.user_id, title: s.title, done: !!s.done, position: Number(s.position) || 0 })));
      }
      if (shiftError) {
        setWorkShifts([]);
        setAuthError("Не удалось загрузить рабочие смены: " + shiftError.message);
      } else {
        setWorkShifts((shiftRows ?? []).map((s: any) => ({ ...s, start_time: String(s.start_time).slice(0,5), end_time: String(s.end_time).slice(0,5), break_minutes: Number(s.break_minutes) || 0, hourly_rate: s.hourly_rate == null ? null : Number(s.hourly_rate), shift_rate: s.shift_rate == null ? null : Number(s.shift_rate), series_id: s.series_id ?? null, series_pattern: s.series_pattern ?? "once" })));
      }
      if (financeError) { setFinanceTransactions([]); setAuthError("Не удалось загрузить финансы: " + financeError.message); }
      else setFinanceTransactions((financeRows ?? []).map((row:any)=>({...row,amount:Number(row.amount)||0,is_paid:!!row.is_paid})));
      if (goalError) { setFinanceGoals([]); setAuthError("Не удалось загрузить финансовые цели: " + goalError.message); }
      else setFinanceGoals((goalRows ?? []).map((row:any)=>({...row,target_amount:Number(row.target_amount)||0,current_amount:Number(row.current_amount)||0})));
      setProfileName(profile?.display_name || user.user_metadata?.full_name || user.email?.split("@")[0] || "Мой профиль");
      setLoadingTasks(false);
    };
    load();
    return () => { activeRequest = false; };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const calendarResult = params.get("google_calendar");
    const calendarError = params.get("message");
    if (calendarResult) {
      setCalendarMessage(calendarResult === "connected"
        ? "Google Calendar успешно подключён."
        : calendarError || "Не удалось подключить Google Calendar. Попробуй ещё раз.");
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    const loadCalendarStatus = async () => {
      const { data, error } = await supabase.functions.invoke("google-calendar", { body: { action: "status" } });
      if (cancelled) return;
      if (error) {
        setCalendarConnected(false);
        setCalendarEmail("");
        if (!calendarResult) setCalendarMessage("Не удалось проверить подключение Google Calendar.");
        return;
      }
      setCalendarConnected(!!data?.connected);
      setCalendarEmail(data?.email || "");
      setSyncedTaskIds(Array.isArray(data?.syncedTaskIds) ? data.syncedTaskIds : []);
    };
    loadCalendarStatus();
    return () => { cancelled = true; };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get("invite") || sessionStorage.getItem("my-planner-invite-token");
    if (!token) return;
    let cancelled = false;
    (async () => {
      const { data: invitedBoardId, error } = await supabase.rpc("accept_planner_board_invite", { p_token: token });
      if (cancelled) return;
      if (error) { setAuthError("Не удалось принять приглашение: " + error.message); return; }
      sessionStorage.removeItem("my-planner-invite-token");
      params.delete("invite");
      const cleanUrl = window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash;
      window.history.replaceState({}, document.title, cleanUrl);
      const { data: boardRows, error: boardLoadError } = await supabase.from("planner_boards").select("id,user_id,title,description,accent,columns").order("created_at");
      if (boardLoadError) setAuthError("Приглашение принято, но не удалось обновить список досок: " + boardLoadError.message);
      else {
        const loaded = (boardRows ?? []).map((b: any) => ({ id:b.id, ownerId:b.user_id, title:b.title, description:b.description || "", accent:b.accent || "violet", columns:Array.isArray(b.columns) ? b.columns : [] })) as PlannerBoard[];
        setBoards(loaded);
        setSelectedBoardId(String(invitedBoardId || ""));
      }
      setAuthMessage("Приглашение принято! Доска теперь доступна в разделе «Доски».");
      setActive("Доски");
    })();
    return () => { cancelled = true; };
  }, [user]);

  useEffect(() => {
    if (!user) { setBoards([]); setSelectedBoardId(""); setBoardMembers([]); return; }
    let activeRequest = true;
    setBoardsLoading(true);
    const loadBoards = async () => {
      const { data, error } = await supabase.from("planner_boards").select("id,user_id,title,description,accent,columns").order("created_at");
      if (!activeRequest) return;
      if (error) setAuthError("Не удалось загрузить доски: " + error.message);
      else {
        const loaded = (data ?? []).map((b: any) => ({ id:b.id, ownerId:b.user_id, title:b.title, description:b.description || "", accent:b.accent || "violet", columns:Array.isArray(b.columns) ? b.columns : [] })) as PlannerBoard[];
        setBoards(loaded);
        setSelectedBoardId(current => current && loaded.some(b=>b.id===current) ? current : loaded[0]?.id || "");
      }
      setBoardsLoading(false);
    };
    loadBoards();
    return () => { activeRequest = false; };
  }, [user]);

  useEffect(() => {
    if (!user || !selectedBoardId) { setBoardMembers([]); return; }
    let activeRequest = true;
    supabase.from("planner_board_members").select("id,board_id,user_id,email,status").eq("board_id", selectedBoardId).order("created_at")
      .then(({ data, error }) => {
        if (!activeRequest) return;
        if (error) setAuthError("Не удалось загрузить участников доски: " + error.message);
        else setBoardMembers((data ?? []) as BoardMember[]);
      });
    return () => { activeRequest = false; };
  }, [user, selectedBoardId]);

  useEffect(() => {
    if (!user) { setNotifications([]); return; }
    let activeRequest = true;
    setNotificationsLoading(true);
    (async () => {
      const [prefsResult, inboxResult] = await Promise.all([
        supabase.from("user_notification_preferences").select("in_app_enabled,email_enabled,push_enabled,google_calendar_enabled,default_reminder_minutes").eq("user_id", user.id).maybeSingle(),
        supabase.from("user_notifications").select("id,title,body,notification_type,source_type,due_at,read_at,created_at").eq("user_id", user.id).order("created_at", {ascending:false}).limit(100)
      ]);
      if (!activeRequest) return;
      if (prefsResult.error) setAuthError("Не удалось загрузить настройки уведомлений: " + prefsResult.error.message);
      else if (prefsResult.data) setNotificationPrefs({ ...(prefsResult.data as NotificationPreferences), time_zone:Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" });
      if (inboxResult.error) setAuthError("Не удалось загрузить уведомления: " + inboxResult.error.message);
      else setNotifications((inboxResult.data ?? []) as PlannerNotification[]);
      setNotificationsLoading(false);
    })();
    return () => { activeRequest = false; };
  }, [user]);

  const unreadNotifications = notifications.filter(n => !n.read_at).length;
  const activeBoard = boards.find(b => b.id === selectedBoardId);
  const now = new Date();
  const currentTime = `${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;
  const isMissed = (task: Task) => !task.done && (task.date < today || (task.date === today && task.time < currentTime));
  const missedTasks = tasks.filter(t => !t.archivedAt && isMissed(t));
  const archivedTasks = tasks.filter(t => !!t.archivedAt);
  const visibleBoards = boards.filter(board => boardScope === "personal" ? board.ownerId === user?.id : board.ownerId !== user?.id);
  const visible = useMemo(() => tasks.filter(t => {
    const matchesTab = active === "Архив" ? !!t.archivedAt : !t.archivedAt && (active === "Все задачи" || (active === "Сегодня" ? t.date === today : active === "Запланировано" ? t.date > today : active === "Пропущенные" ? isMissed(t) : true));
    const matchesQuery = t.title.toLowerCase().includes(query.toLowerCase());
    const matchesFilter = filter === "Все" || (filter === "Выполнено" ? t.done : !t.done);
    return matchesTab && matchesQuery && matchesFilter;
  }).sort((a,b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)), [tasks, active, query, filter, currentTime]);
  const selectedDay = new Date(selectedDate + "T12:00:00");
  const monthStart = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), 1, 12);
  const monthGridStart = mondayStart(monthStart);
  const monthDays = Array.from({length:42}, (_,i) => { const d = new Date(monthGridStart); d.setDate(d.getDate()+i); return d; });
  const weekStart = mondayStart(selectedDay);
  const weekDays = Array.from({length:7}, (_,i) => { const d = new Date(weekStart); d.setDate(d.getDate()+i); return d; });
  const selectedDayTasks = tasks.filter(t => !t.archivedAt && t.date === selectedDate).sort((a,b)=>a.time.localeCompare(b.time));
  const selectedDayShifts = workShifts.filter(s => s.shift_date === selectedDate || s.end_date === selectedDate).sort((a,b)=>a.start_time.localeCompare(b.start_time));
  const todayTasks = tasks.filter(t => !t.archivedAt && t.date === today);
  const todayShifts = workShifts.filter(s => s.shift_date <= today && s.end_date >= today).sort((a,b)=>a.start_time.localeCompare(b.start_time));
  const upcomingShifts = workShifts.filter(s => s.shift_date > today).sort((a,b)=>a.shift_date.localeCompare(b.shift_date)||a.start_time.localeCompare(b.start_time));
  const pastShifts = workShifts.filter(s => s.end_date < today).sort((a,b)=>b.shift_date.localeCompare(a.shift_date)||b.start_time.localeCompare(a.start_time));
  const financeMonthRows = financeTransactions.filter(t=>t.transaction_date.slice(0,7)===financeMonth);
  const financeVisibleRows = financeView==="income" ? financeMonthRows.filter(t=>t.entry_type==="income") : financeView==="expenses" ? financeMonthRows.filter(t=>t.entry_type==="expense") : financeMonthRows;
  const financeActualIncome = financeMonthRows.filter(t=>t.entry_type==="income"&&t.status==="actual").reduce((sum,t)=>sum+t.amount,0);
  const financeActualExpenses = financeMonthRows.filter(t=>t.entry_type==="expense"&&t.status==="actual").reduce((sum,t)=>sum+t.amount,0);
  const financePlannedIncome = financeMonthRows.filter(t=>t.entry_type==="income"&&t.status==="planned").reduce((sum,t)=>sum+t.amount,0);
  const financePlannedExpenses = financeMonthRows.filter(t=>t.entry_type==="expense"&&t.status==="planned").reduce((sum,t)=>sum+t.amount,0);


  async function saveNotificationPreferences() {
    if (!user) return;
    setNotificationSaving(true); setNotificationMessage("");
    const { error } = await supabase.from("user_notification_preferences").upsert({ user_id:user.id, ...notificationPrefs, time_zone:Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", updated_at:new Date().toISOString() });
    setNotificationSaving(false);
    if (error) { setNotificationMessage("Не удалось сохранить настройки: " + error.message); return; }
    setNotificationMessage("Настройки уведомлений сохранены.");
  }
  async function markNotificationRead(id:string) {
    if (!user) return;
    const { error } = await supabase.from("user_notifications").update({ read_at:new Date().toISOString() }).eq("id",id).eq("user_id",user.id);
    if (error) { setNotificationMessage("Не удалось отметить уведомление: " + error.message); return; }
    setNotifications(prev=>prev.map(n=>n.id===id?{...n,read_at:new Date().toISOString()}:n));
  }
  async function markAllNotificationsRead() {
    if (!user || unreadNotifications===0) return;
    const stamp=new Date().toISOString();
    const { error } = await supabase.from("user_notifications").update({ read_at:stamp }).eq("user_id",user.id).is("read_at",null);
    if (error) { setNotificationMessage("Не удалось обновить уведомления: " + error.message); return; }
    setNotifications(prev=>prev.map(n=>({...n,read_at:n.read_at||stamp})));
  }

  async function submitAuth(e: FormEvent) {
    e.preventDefault(); setAuthError(""); setAuthMessage("");
    if (authMode === "signup") {
      const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { full_name: fullName.trim() }, emailRedirectTo: window.location.origin + "/my-planner/" } });
      if (error) setAuthError(error.message);
      else if (data.session) setAuthMessage("Аккаунт создан. Добро пожаловать!");
      else setAuthMessage("Почти готово! Проверь почту и перейди по ссылке подтверждения регистрации.");
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) setAuthError(error.message);
    }
  }
  async function googleLogin() {
    setAuthError(""); setAuthMessage("");
    const inviteToken = sessionStorage.getItem("my-planner-invite-token") || new URLSearchParams(window.location.search).get("invite");
    const redirectTo = window.location.origin + "/my-planner/" + (inviteToken ? "?invite=" + encodeURIComponent(inviteToken) : "");
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    if (error) setAuthError(error.message);
  }
  async function logout() { await supabase.auth.signOut(); setTasks([]); setActive("Сегодня"); }

  async function persistBoard(board: PlannerBoard) {
    if (!user) return false;
    setBoardBusy(true);
    const existing = boards.some(b => b.id === board.id);
    const payload = { title:board.title, description:board.description, accent:board.accent, columns:board.columns, updated_at:new Date().toISOString() };
    const result = existing
      ? await supabase.from("planner_boards").update(payload).eq("id", board.id)
      : await supabase.from("planner_boards").insert({ id:board.id, user_id:user.id, ...payload });
    setBoardBusy(false);
    if (result.error) { setAuthError("Не удалось сохранить доску: " + result.error.message); return false; }
    setBoards(prev => prev.some(b=>b.id===board.id) ? prev.map(b=>b.id===board.id?board:b) : [...prev,board]);
    return true;
  }
  async function createBoard(e: FormEvent) {
    e.preventDefault();
    if (!boardTitle.trim()) return;
    const board: PlannerBoard = {
      id:crypto.randomUUID(), ownerId:user!.id, title:boardTitle.trim(), description:boardDescription.trim(), accent:"violet",
      columns:[
        {id:crypto.randomUUID(),title:"Идеи",cards:[]},
        {id:crypto.randomUUID(),title:"В работе",cards:[]},
        {id:crypto.randomUUID(),title:"Готово",cards:[]}
      ]
    };
    if (await persistBoard(board)) {
      setBoardScope("personal"); setSelectedBoardId(board.id); setBoardTitle(""); setBoardDescription(""); setShowBoardForm(false); setActive("Доски");
    }
  }
  function openNewCard(columnId:string) {
    setCardColumnId(columnId); setCardTitle(""); setCardDescription(""); setCardTaskId(""); setCardDueDate(""); setCardDueTime("12:00"); setCardAssigneeId(""); setEditingCardId(""); setShowCardForm(true);
  }
  function openEditCard(columnId:string, card:BoardCard) {
    setCardColumnId(columnId); setCardTitle(card.title); setCardDescription(card.description || "");
    setCardTaskId(card.taskId || ""); setCardDueDate(card.dueDate || ""); setCardDueTime(card.dueTime || "12:00"); setCardAssigneeId(card.assigneeId || ""); setEditingCardId(card.id); setShowCardForm(true);
  }
  async function saveBoardCard(e:FormEvent) {
    e.preventDefault();
    const board=boards.find(b=>b.id===selectedBoardId); if(!board || !cardTitle.trim()) return;
    const card:BoardCard={id:editingCardId || crypto.randomUUID(),title:cardTitle.trim(),description:cardDescription.trim(),...(cardTaskId?{taskId:cardTaskId}:{}),...(cardDueDate?{dueDate:cardDueDate,dueTime:cardDueTime}:{}),...(cardAssigneeId?{assigneeId:cardAssigneeId}:{})};
    const updated={...board,columns:board.columns.map(col=>col.id===cardColumnId?{...col,cards:editingCardId?col.cards.map(c=>c.id===editingCardId?card:c):[...col.cards,card]}:col)};
    if(await persistBoard(updated)) setShowCardForm(false);
  }
  async function inviteBoardMember(e:FormEvent) {
    e.preventDefault();
    if (!selectedBoardId || !inviteEmail.trim()) return;
    setInviteBusy(true);
    const { data, error } = await supabase.rpc("invite_planner_board_member", { p_board_id:selectedBoardId, p_email:inviteEmail.trim() });
    setInviteBusy(false);
    if (error) { setAuthError("Не удалось создать приглашение: " + error.message); return; }
    const token = String(data || "");
    if (!token) { setAuthError("Ссылка приглашения не была создана. Попробуй ещё раз."); return; }
    setInviteShareLink(window.location.origin + "/my-planner/?invite=" + encodeURIComponent(token));
    setInviteEmail("");
    const { data: members } = await supabase.from("planner_board_members").select("id,board_id,user_id,email,status").eq("board_id", selectedBoardId).order("created_at");
    setBoardMembers((members ?? []) as BoardMember[]);
  }
  async function removeBoardMember(memberId:string) {
    const { error } = await supabase.rpc("remove_planner_board_member", { p_member_id:memberId });
    if (error) { setAuthError("Не удалось удалить участника: " + error.message); return; }
    setBoardMembers(prev => prev.filter(m => m.id !== memberId));
  }

  async function renameBoardColumn(columnId:string) {
    const board=boards.find(b=>b.id===selectedBoardId);const column=board?.columns.find(c=>c.id===columnId);if(!board||!column)return;
    const next=window.prompt("Название колонки",column.title);if(!next?.trim())return;
    await persistBoard({...board,columns:board.columns.map(c=>c.id===columnId?{...c,title:next.trim()}:c)});
  }
  async function deleteBoardColumn(columnId:string) {
    const board=boards.find(b=>b.id===selectedBoardId);if(!board)return;
    if(!window.confirm("Удалить колонку вместе с карточками?"))return;
    await persistBoard({...board,columns:board.columns.filter(c=>c.id!==columnId)});
  }
  async function deleteBoardCard() {
    const board=boards.find(b=>b.id===selectedBoardId);if(!board||!editingCardId)return;
    if(!window.confirm("Удалить эту карточку?"))return;
    const updated={...board,columns:board.columns.map(col=>({...col,cards:col.cards.filter(card=>card.id!==editingCardId)}))};
    if(await persistBoard(updated))setShowCardForm(false);
  }
  async function addBoardColumn() {
    const board=boards.find(b=>b.id===selectedBoardId); if(!board || !newColumnTitle.trim()) return;
    const updated={...board,columns:[...board.columns,{id:crypto.randomUUID(),title:newColumnTitle.trim(),cards:[]}]};
    if(await persistBoard(updated)) setNewColumnTitle("");
  }
  async function toggleBoardCardDone(columnId:string, cardId:string) {
    const board=boards.find(b=>b.id===selectedBoardId); if(!board) return;
    const sourceColumn=board.columns.find(col=>col.id===columnId);
    const sourceCard=sourceColumn?.cards.find(card=>card.id===cardId);
    if(!sourceColumn || !sourceCard) return;
    const nextDone=!sourceCard.done;
    const targetColumn=nextDone
      ? board.columns.find(col=>col.title.trim().toLocaleLowerCase("ru-RU")==="готово")
      : (board.columns.find(col=>col.title.trim().toLocaleLowerCase("ru-RU")==="в работе") || board.columns.find(col=>col.title.trim().toLocaleLowerCase("ru-RU")!=="готово"));
    const updated={...board,columns:board.columns.map(col=>({...col,cards:col.id===columnId
      ? col.cards.filter(card=>card.id!==cardId)
      : col.cards})).map(col=>col.id===(targetColumn?.id || columnId)
        ? {...col,cards:[...col.cards,{...sourceCard,done:nextDone}]}
        : col)};
    await persistBoard(updated);
  }
  async function moveBoardCard(targetColumnId:string) {
    const board=boards.find(b=>b.id===selectedBoardId); if(!board || !draggedCardId) return;
    let moving:BoardCard|undefined;
    const without=board.columns.map(col=>({...col,cards:col.cards.filter(card=>{if(card.id===draggedCardId){moving=card;return false;}return true;})}));
    if(!moving) return;
    const updated={...board,columns:without.map(col=>col.id===targetColumnId?{...col,cards:[...col.cards,moving!]}:col)};
    setDraggedCardId("");
    await persistBoard(updated);
  }
  async function deleteBoard(boardId:string) {
    if(!user || !window.confirm("Удалить эту доску и её карточки? Задачи в планнере останутся.")) return;
    const {error}=await supabase.from("planner_boards").delete().eq("id",boardId).eq("user_id",user.id);
    if(error){setAuthError("Не удалось удалить доску: "+error.message);return;}
    const remaining=boards.filter(b=>b.id!==boardId);setBoards(remaining);setSelectedBoardId(remaining[0]?.id||"");
  }



  function openNewWorkShift() {
    setEditingShiftId(""); setShiftTitle("Рабочая смена"); setShiftWorkplace("");
    setShiftDate(selectedDate || today); setShiftStart("09:00"); setShiftEnd("18:00");
    setShiftBreak("60"); setShiftPayType("none"); setShiftHourlyRate(""); setShiftRate("");
    setShiftNotes(""); setShiftPattern("once");
    const until=new Date((selectedDate || today)+"T12:00:00"); until.setDate(until.getDate()+30); setShiftUntil(toDateKey(until));
    setShowShiftForm(true);
  }
  function openEditWorkShift(shift: WorkShift) {
    setEditingShiftId(shift.id); setShiftTitle(shift.title); setShiftWorkplace(shift.workplace || "");
    setShiftDate(shift.shift_date); setShiftStart(shift.start_time); setShiftEnd(shift.end_time);
    setShiftBreak(String(shift.break_minutes)); setShiftPayType(shift.pay_type);
    setShiftHourlyRate(shift.hourly_rate == null ? "" : String(shift.hourly_rate));
    setShiftRate(shift.shift_rate == null ? "" : String(shift.shift_rate));
    setShiftNotes(shift.notes || ""); setShiftPattern("once"); setShowShiftForm(true);
  }
  async function addWorkShift(e: FormEvent) {
    e.preventDefault();
    if (!user || !shiftTitle.trim()) return;
    const endDate = shiftEnd <= shiftStart
      ? (() => { const d = new Date(shiftDate + "T12:00:00"); d.setDate(d.getDate()+1); return toDateKey(d); })()
      : shiftDate;
    const breakMinutes = Number(shiftBreak);
    if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 720) { setAuthError("Проверь продолжительность перерыва."); return; }
    const hourlyRate = shiftPayType === "hourly" ? Number(shiftHourlyRate) : null;
    const perShiftRate = shiftPayType === "per_shift" ? Number(shiftRate) : null;
    if (shiftPayType === "hourly" && (!Number.isFinite(hourlyRate) || hourlyRate! < 0)) { setAuthError("Укажи корректную почасовую ставку."); return; }
    if (shiftPayType === "per_shift" && (!Number.isFinite(perShiftRate) || perShiftRate! < 0)) { setAuthError("Укажи корректную оплату за смену."); return; }
    const base = { title:shiftTitle.trim(), workplace:shiftWorkplace.trim(), shift_date:shiftDate, start_time:shiftStart, end_date:endDate, end_time:shiftEnd, break_minutes:breakMinutes, pay_type:shiftPayType, hourly_rate:hourlyRate, shift_rate:perShiftRate, notes:shiftNotes.trim() };
    if (editingShiftId) {
      const candidate = { ...base, id:editingShiftId, user_id:user.id, series_id:null, series_pattern:"once" as const };
      const otherShifts = workShifts.filter(s=>s.id!==editingShiftId);
      const interval = shiftInterval(candidate);
      const taskHits = tasks.filter(t=>!t.done && intervalsOverlap(interval,{start:new Date(t.date+"T"+t.time+":00").getTime(),end:new Date(t.date+"T"+t.time+":00").getTime()+t.duration_minutes*60000}));
      const shiftHits = otherShifts.filter(s=>intervalsOverlap(interval,shiftInterval(s)));
      if ((taskHits.length || shiftHits.length) && !window.confirm("Эта смена пересекается с расписанием: "+[...taskHits.map(t=>"задача «"+t.title+"»"),...shiftHits.map(s=>"смена «"+s.title+"»")].join(", ")+". Всё равно сохранить изменения?")) return;
      setShiftSaving(true);
      const {data,error}=await supabase.from("work_shifts").update({...base,updated_at:new Date().toISOString()}).eq("id",editingShiftId).eq("user_id",user.id).select("*").single();
      setShiftSaving(false);
      if(error||!data){setAuthError("Не удалось обновить смену: "+(error?.message||"нет подтверждения сохранения"));return;}
      setWorkShifts(prev=>prev.map(s=>s.id===editingShiftId?{...data,start_time:String(data.start_time).slice(0,5),end_time:String(data.end_time).slice(0,5),break_minutes:Number(data.break_minutes)||0,hourly_rate:data.hourly_rate==null?null:Number(data.hourly_rate),shift_rate:data.shift_rate==null?null:Number(data.shift_rate),series_id:data.series_id??null,series_pattern:data.series_pattern??"once"}:s).sort((a,b)=>a.shift_date.localeCompare(b.shift_date)||a.start_time.localeCompare(b.start_time)));
      setShowShiftForm(false); setEditingShiftId(""); return;
    }
    const dates:string[]=[shiftDate];
    if(shiftPattern!=="once"){
      const until=new Date(shiftUntil+"T12:00:00");
      const first=new Date(shiftDate+"T12:00:00");
      if(Number.isNaN(until.getTime())||until<first){setAuthError("Дата окончания графика должна быть не раньше первой смены.");return;}
      const maxDays=Math.ceil((until.getTime()-first.getTime())/86400000);
      if(maxDays>365){setAuthError("Пока можно создать график максимум на год вперёд.");return;}
      const cycle=shiftPattern==="2/2"?[2,2]:shiftPattern==="5/2"?[5,2]:shiftPattern==="3/3"?[3,3]:[Number(shiftCustomWork),Number(shiftCustomRest)];
      if(cycle.some(v=>!Number.isInteger(v)||v<1||v>14)){setAuthError("Для индивидуального цикла укажи от 1 до 14 рабочих и выходных дней.");return;}
      for(let offset=1;offset<=maxDays;offset++){if(offset%(cycle[0]+cycle[1])<cycle[0]){const d=new Date(first);d.setDate(d.getDate()+offset);dates.push(toDateKey(d));}}
    }
    const seriesId=shiftPattern==="once"?null:crypto.randomUUID();
    const rows=dates.map(day=>{
      const endDay=shiftEnd<=shiftStart?(()=>{const d=new Date(day+"T12:00:00");d.setDate(d.getDate()+1);return toDateKey(d)})():day;
      return {id:crypto.randomUUID(),user_id:user.id,...base,shift_date:day,end_date:endDay,series_id:seriesId,series_pattern:shiftPattern};
    });
    const newIntervals=rows.map(row=>({row,interval:shiftInterval(row)}));
    const taskHits=new Set<string>(); const shiftHits=new Set<string>();
    for(const item of newIntervals){
      tasks.filter(t=>!t.done&&intervalsOverlap(item.interval,{start:new Date(t.date+"T"+t.time+":00").getTime(),end:new Date(t.date+"T"+t.time+":00").getTime()+t.duration_minutes*60000})).forEach(t=>taskHits.add(t.title));
      workShifts.filter(s=>intervalsOverlap(item.interval,shiftInterval(s))).forEach(s=>shiftHits.add(s.title));
    }
    if((taskHits.size||shiftHits.size)&&!window.confirm("В создаваемом графике есть пересечения: "+[...Array.from(taskHits).map(t=>"задача «"+t+"»"),...Array.from(shiftHits).map(s=>"смена «"+s+"»")].join(", ")+". Создать смены несмотря на пересечения?"))return;
    setShiftSaving(true);
    const {data,error}=await supabase.from("work_shifts").insert(rows).select("*");
    setShiftSaving(false);
    if(error||!data||data.length!==rows.length){setAuthError("Не удалось полностью сохранить график: "+(error?.message||"база вернула не все смены"));return;}
    setWorkShifts(prev=>[...prev,...data.map((s:any)=>({...s,start_time:String(s.start_time).slice(0,5),end_time:String(s.end_time).slice(0,5),break_minutes:Number(s.break_minutes)||0,hourly_rate:s.hourly_rate==null?null:Number(s.hourly_rate),shift_rate:s.shift_rate==null?null:Number(s.shift_rate),series_id:s.series_id??null,series_pattern:s.series_pattern??"once"}))].sort((a,b)=>a.shift_date.localeCompare(b.shift_date)||a.start_time.localeCompare(b.start_time)));
    setShowShiftForm(false); setEditingShiftId(""); setShiftTitle("Рабочая смена"); setShiftWorkplace(""); setShiftBreak("60"); setShiftPayType("none"); setShiftHourlyRate(""); setShiftRate(""); setShiftNotes(""); setShiftPattern("once");
  }
  async function deleteWorkShift(id: string) {
    if (!user || !window.confirm("Удалить эту рабочую смену?")) return;
    const { error } = await supabase.from("work_shifts").delete().eq("id",id).eq("user_id",user.id);
    if (error) { setAuthError("Не удалось удалить смену: " + error.message); return; }
    setWorkShifts(prev => prev.filter(shift => shift.id !== id));
  }
  function findNextFreeTime(day: string, duration: number, fromTime: string, excludeTaskId = ""): string | null {
    if (!day || !Number.isInteger(duration) || duration < 5) return null;
    const dayStart = new Date(day + "T00:00:00").getTime();
    const dayEnd = dayStart + 24 * 60 * 60 * 1000;
    const [fromHours, fromMinutes] = (fromTime || "07:00").split(":").map(Number);
    const requested = dayStart + ((Number(fromHours) || 0) * 60 + (Number(fromMinutes) || 0)) * 60000;
    const earliest = Math.max(requested, dayStart + 7 * 60 * 60000);
    const latest = dayStart + 22 * 60 * 60000;
    const busy: {start:number;end:number}[] = [];
    tasks.filter(t => !t.done && t.id !== excludeTaskId).forEach(t => {
      const start = new Date(t.date + "T" + t.time + ":00").getTime();
      busy.push({start, end:start + t.duration_minutes * 60000});
    });
    workShifts.forEach(s => busy.push(shiftInterval(s)));
    for (let start = Math.ceil(earliest / 300000) * 300000; start + duration * 60000 <= Math.min(latest + 2 * 60 * 60000, dayEnd); start += 5 * 60000) {
      const candidate = {start, end:start + duration * 60000};
      if (!busy.some(interval => intervalsOverlap(candidate, interval))) {
        const d = new Date(start);
        return String(d.getHours()).padStart(2,"0") + ":" + String(d.getMinutes()).padStart(2,"0");
      }
    }
    return null;
  }
  function applyFreeTimeSuggestion(mode: "new" | "edit") {
    const day = mode === "new" ? date : editTaskDate;
    const duration = Number(mode === "new" ? durationMinutes : editTaskDuration);
    const from = mode === "new" ? time : editTaskTime;
    const suggestion = findNextFreeTime(day, duration, from, mode === "edit" ? editingTaskId : "");
    if (!suggestion) {
      setScheduleHint("В этот день нет свободного промежутка подходящей длины с 07:00 до 24:00. Попробуй другую дату или меньшую длительность.");
      return;
    }
    if (mode === "new") setTime(suggestion); else setEditTaskTime(suggestion);
    setScheduleHint("Нашла свободное время: " + suggestion + ". Учтены задачи и рабочие смены.");
  }
  function getTaskShiftConflicts(task: Task) {
    if (task.done) return [];
    const start = new Date(task.date + "T" + task.time + ":00").getTime();
    const interval = {start, end:start + task.duration_minutes * 60000};
    return workShifts.filter(shift => intervalsOverlap(interval, shiftInterval(shift)));
  }
  function openFinanceForm(item?: FinanceTransaction) {
    setEditingFinanceId(item?.id || "");
    setFinanceType(item?.entry_type || "expense");
    setFinanceTitle(item?.title || "");
    setFinanceAmount(item ? String(item.amount) : "");
    setFinanceCategory(item?.category || (item?.entry_type==="income"?"Работа":"Другое"));
    setFinanceDate(item?.transaction_date || today);
    setFinanceStatus(item?.status || "actual");
    setFinancePaid(item?.is_paid ?? true);
    setFinanceNotes(item?.notes || "");
    setShowFinanceForm(true);
  }
  async function saveFinanceTransaction(e: FormEvent) {
    e.preventDefault();
    if (!user || !financeTitle.trim()) return;
    const amount=Number(financeAmount.replace(",","."));
    if (!Number.isFinite(amount)||amount<=0) { setAuthError("Укажи сумму больше нуля."); return; }
    setFinanceSaving(true);
    const payload={entry_type:financeType,title:financeTitle.trim(),amount,category:financeCategory,transaction_date:financeDate,status:financeStatus,is_paid:financeStatus==="planned"?financePaid:financePaid,notes:financeNotes.trim(),updated_at:new Date().toISOString()};
    if(editingFinanceId){
      const {data,error}=await supabase.from("finance_transactions").update(payload).eq("id",editingFinanceId).eq("user_id",user.id).select("*").single();
      setFinanceSaving(false);
      if(error||!data){setAuthError("Не удалось обновить операцию: "+(error?.message||"нет подтверждения"));return;}
      setFinanceTransactions(prev=>prev.map(t=>t.id===editingFinanceId?{...data,amount:Number(data.amount)||0,is_paid:!!data.is_paid}:t));
    }else{
      const {data,error}=await supabase.from("finance_transactions").insert({...payload,user_id:user.id}).select("*").single();
      setFinanceSaving(false);
      if(error||!data){setAuthError("Не удалось сохранить операцию: "+(error?.message||"нет подтверждения"));return;}
      setFinanceTransactions(prev=>[{...data,amount:Number(data.amount)||0,is_paid:!!data.is_paid},...prev]);
    }
    setShowFinanceForm(false);setEditingFinanceId("");
  }
  async function updateFinanceTransaction(id:string,changes:Partial<Pick<FinanceTransaction,"status"|"is_paid">>) {
    if(!user)return;
    const {data,error}=await supabase.from("finance_transactions").update({...changes,updated_at:new Date().toISOString()}).eq("id",id).eq("user_id",user.id).select("*").single();
    if(error||!data){setAuthError("Не удалось обновить финансовую запись: "+(error?.message||"нет подтверждения"));return;}
    setFinanceTransactions(prev=>prev.map(t=>t.id===id?{...data,amount:Number(data.amount)||0,is_paid:!!data.is_paid}:t));
  }
  async function deleteFinanceTransaction(id:string) {
    if(!user||!window.confirm("Удалить эту финансовую запись?"))return;
    const {error}=await supabase.from("finance_transactions").delete().eq("id",id).eq("user_id",user.id);
    if(error){setAuthError("Не удалось удалить запись: "+error.message);return;}
    setFinanceTransactions(prev=>prev.filter(t=>t.id!==id));
  }
  async function addFinanceGoal(e:FormEvent) {
    e.preventDefault();if(!user||!goalTitle.trim())return;
    const target=Number(goalTargetAmount.replace(",","."));
    const current=Number(goalCurrentAmount.replace(",",".")||0);
    if(!Number.isFinite(target)||target<=0||!Number.isFinite(current)||current<0){setAuthError("Проверь суммы финансовой цели.");return;}
    setGoalSaving(true);
    const {data,error}=await supabase.from("finance_goals").insert({user_id:user.id,title:goalTitle.trim(),target_amount:target,current_amount:current,target_date:goalDate||null,category:goalCategory,notes:goalNotes.trim()}).select("*").single();
    setGoalSaving(false);
    if(error||!data){setAuthError("Не удалось создать финансовую цель: "+(error?.message||"нет подтверждения"));return;}
    setFinanceGoals(prev=>[{...data,target_amount:Number(data.target_amount),current_amount:Number(data.current_amount)},...prev]);
    setShowGoalForm(false);setGoalTitle("");setGoalTargetAmount("");setGoalCurrentAmount("0");setGoalDate("");setGoalCategory("Накопления");setGoalNotes("");
  }
  async function contributeToGoal(goal:FinanceGoal) {
    if(!user)return;
    const raw=window.prompt("Сколько добавить к цели «"+goal.title+"»?","1000");
    if(raw===null)return;
    const amount=Number(raw.replace(",","."));
    if(!Number.isFinite(amount)||amount<=0){setAuthError("Укажи сумму пополнения больше нуля.");return;}
    const next=goal.current_amount+amount;
    const {data,error}=await supabase.from("finance_goals").update({current_amount:next,updated_at:new Date().toISOString()}).eq("id",goal.id).eq("user_id",user.id).select("*").single();
    if(error||!data){setAuthError("Не удалось пополнить цель: "+(error?.message||"нет подтверждения"));return;}
    setFinanceGoals(prev=>prev.map(g=>g.id===goal.id?{...g,current_amount:Number(data.current_amount)||0}:g));
  }
  async function deleteFinanceGoal(id:string) {
    if(!user||!window.confirm("Удалить финансовую цель?"))return;
    const {error}=await supabase.from("finance_goals").delete().eq("id",id).eq("user_id",user.id);
    if(error){setAuthError("Не удалось удалить цель: "+error.message);return;}
    setFinanceGoals(prev=>prev.filter(g=>g.id!==id));
  }
  async function addTask(e: FormEvent) {
    e.preventDefault(); if (!title.trim() || !user) return;
    const duration = Number(durationMinutes);
    if (!Number.isInteger(duration) || duration < 5 || duration > 1440) { setAuthError("Выбери продолжительность задачи."); return; }
    const interval = Math.max(1, Math.min(365, Number(repeatInterval) || 1));
    const task: Task = { id: crypto.randomUUID(), title: title.trim(), description: description.trim(), date, time, duration_minutes: duration, category, priority, done: false, archivedAt: null, repeat_type: repeatType, repeat_interval: interval, repeat_until: repeatUntil || null };
    if (task.repeat_until && task.repeat_until < task.date) { setAuthError("Дата окончания повторения не может быть раньше даты задачи."); return; }
    const conflicts = taskConflicts(task, tasks);
    const shiftConflicts = getTaskShiftConflicts(task);
    if ((conflicts.length || shiftConflicts.length) && !window.confirm([
      conflicts.length ? "Пересечение с задачами:\n" + conflicts.map(item => "• " + item.title + " — " + item.time + " (" + item.date + ")").join("\n") : "",
      shiftConflicts.length ? "Пересечение с рабочими сменами:\n" + shiftConflicts.map(item => "• " + item.title + " — " + item.start_time + "–" + item.end_time + " (" + item.shift_date + ")").join("\n") : ""
    ].filter(Boolean).join("\n\n") + "\n\nВсё равно добавить задачу?")) return;
    const { data, error } = await supabase.from("tasks").insert({ id: task.id, user_id: user.id, title: task.title, description: task.description, task_date: task.date, task_time: task.time, duration_minutes: task.duration_minutes, category: task.category, priority: task.priority, done: false, repeat_type: task.repeat_type, repeat_interval: task.repeat_interval, repeat_until: task.repeat_until }).select("id").single();
    if (error || !data?.id) {
      setAuthError("Задача не подтверждена базой данных: " + (error?.message || "нет подтверждения сохранения"));
      return;
    }
    setTasks(prev => [...prev, task]);
    setTitle(""); setDescription(""); setDurationMinutes(""); setRepeatType("none"); setRepeatInterval("1"); setRepeatUntil(""); setScheduleHint(""); setShowForm(false);
  }
  function openTaskEditor(task: Task) {
    setNewSubtaskTitle("");
    setEditingTaskId(task.id);
    setScheduleHint("");
    setEditTaskTitle(task.title);
    setEditTaskDescription(task.description || "");
    setEditTaskDate(task.date);
    setEditTaskTime(task.time);
    setEditTaskDuration(String(task.duration_minutes || 30));
    setEditTaskCategory(task.category || "Личное");
    setEditTaskPriority(task.priority || "Средний");
    setEditRepeatType(task.repeat_type || "none");
    setEditRepeatInterval(String(task.repeat_interval || 1));
    setEditRepeatUntil(task.repeat_until || "");
  }
  async function addSubtask() {
    const title = newSubtaskTitle.trim();
    if (!user || !editingTaskId || !title || subtaskSaving) return;
    setSubtaskSaving(true);
    const nextPosition = subtasks.filter(s => s.task_id === editingTaskId).length;
    const { data, error } = await supabase.from("task_subtasks").insert({ task_id: editingTaskId, user_id: user.id, title, position: nextPosition }).select("*").single();
    setSubtaskSaving(false);
    if (error || !data) {
      setAuthError("Не удалось добавить подзадачу: " + (error?.message || "нет подтверждения сохранения"));
      return;
    }
    setSubtasks(prev => [...prev, { id: data.id, task_id: data.task_id, user_id: data.user_id, title: data.title, done: !!data.done, position: Number(data.position) || 0 }]);
    setNewSubtaskTitle("");
  }
  async function toggleSubtask(subtask: TaskSubtask) {
    if (!user || subtaskBusyId) return;
    setSubtaskBusyId(subtask.id);
    const { error } = await supabase.from("task_subtasks").update({ done: !subtask.done }).eq("id", subtask.id).eq("user_id", user.id);
    setSubtaskBusyId("");
    if (error) { setAuthError("Не удалось обновить подзадачу: " + error.message); return; }
    setSubtasks(prev => prev.map(s => s.id === subtask.id ? { ...s, done: !subtask.done } : s));
  }
  async function removeSubtask(id: string) {
    if (!user || subtaskBusyId) return;
    setSubtaskBusyId(id);
    const { error } = await supabase.from("task_subtasks").delete().eq("id", id).eq("user_id", user.id);
    setSubtaskBusyId("");
    if (error) { setAuthError("Не удалось удалить подзадачу: " + error.message); return; }
    setSubtasks(prev => prev.filter(s => s.id !== id));
  }
  async function saveTaskChanges(e: FormEvent) {
    e.preventDefault();
    if (!user || !editingTaskId || !editTaskTitle.trim()) return;
    const duration = Number(editTaskDuration);
    if (!Number.isInteger(duration) || duration < 5 || duration > 1440) {
      setAuthError("Выбери корректную продолжительность задачи.");
      return;
    }
    const changes = {
      title: editTaskTitle.trim(),
      description: editTaskDescription.trim(),
      task_date: editTaskDate,
      task_time: editTaskTime,
      duration_minutes: duration,
      category: editTaskCategory,
      priority: editTaskPriority,
      repeat_type: editRepeatType,
      repeat_interval: Math.max(1, Math.min(365, Number(editRepeatInterval) || 1)),
      repeat_until: editRepeatUntil || null
    };
    if (changes.repeat_until && changes.repeat_until < changes.task_date) { setAuthError("Дата окончания повторения не может быть раньше даты задачи."); return; }
    const savedTaskId = editingTaskId;
    const candidate: Task = { id: savedTaskId, title: changes.title, description: changes.description, date: changes.task_date, time: changes.task_time, duration_minutes: changes.duration_minutes, category: changes.category, priority: changes.priority, done: tasks.find(task => task.id === savedTaskId)?.done ?? false, archivedAt: tasks.find(task => task.id === savedTaskId)?.archivedAt ?? null, repeat_type: changes.repeat_type, repeat_interval: changes.repeat_interval, repeat_until: changes.repeat_until };
    const conflicts = taskConflicts(candidate, tasks);
    const shiftConflicts = getTaskShiftConflicts(candidate);
    if ((conflicts.length || shiftConflicts.length) && !window.confirm([
      conflicts.length ? "Пересечение с задачами:\n" + conflicts.map(item => "• " + item.title + " — " + item.time + " (" + item.date + ")").join("\n") : "",
      shiftConflicts.length ? "Пересечение с рабочими сменами:\n" + shiftConflicts.map(item => "• " + item.title + " — " + item.start_time + "–" + item.end_time + " (" + item.shift_date + ")").join("\n") : ""
    ].filter(Boolean).join("\n\n") + "\n\nВсё равно сохранить изменения?")) return;
    setEditTaskSaving(true);
    const shouldSyncToGoogle = syncedTaskIds.includes(savedTaskId);
    const { error } = await supabase.from("tasks").update(changes).eq("id", savedTaskId).eq("user_id", user.id);
    setEditTaskSaving(false);
    if (error) {
      setAuthError("Не удалось сохранить изменения задачи: " + error.message);
      return;
    }
    setTasks(prev => prev.map(task => task.id === editingTaskId ? {
      ...task, title: changes.title, description: changes.description, date: changes.task_date, time: changes.task_time,
      duration_minutes: changes.duration_minutes, category: changes.category, priority: changes.priority, repeat_type: changes.repeat_type, repeat_interval: changes.repeat_interval, repeat_until: changes.repeat_until
    } : task));
    setEditingTaskId("");
    if (shouldSyncToGoogle) {
      const { data: syncData, error: syncError } = await supabase.functions.invoke("google-calendar", { body: { action: "sync", taskIds: [savedTaskId], timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } });
      const failures = Array.isArray(syncData?.failures) ? syncData.failures : [];
      if (syncError || syncData?.error || Number(syncData?.synced) !== 1 || failures.length) {
        const message = failures[0] || syncData?.error || syncError?.message || "Не удалось обновить событие Google Calendar.";
        setTaskSyncErrors(prev => ({ ...prev, [savedTaskId]: message }));
        setCalendarMessage("Задача сохранена, но Google Calendar не обновился: " + message);
      } else {
        setTaskSyncErrors(prev => ({ ...prev, [savedTaskId]: "" }));
        setCalendarMessage("Задача сохранена и обновлена в Google Calendar.");
      }
    }
  }

  async function archiveTask(id: string) {
    if (!user) return;
    const stamp = new Date().toISOString();
    const { error } = await supabase.from("tasks").update({ archived_at: stamp }).eq("id", id).eq("user_id", user.id);
    if (error) { setAuthError("Не удалось переместить задачу в архив: " + error.message); return; }
    setTasks(prev => prev.map(t => t.id === id ? { ...t, archivedAt: stamp } : t));
  }
  async function restoreTask(id: string) {
    if (!user) return;
    const { error } = await supabase.from("tasks").update({ archived_at: null }).eq("id", id).eq("user_id", user.id);
    if (error) { setAuthError("Не удалось восстановить задачу: " + error.message); return; }
    setTasks(prev => prev.map(t => t.id === id ? { ...t, archivedAt: null } : t));
  }
  async function toggle(id: string) {
    const task = tasks.find(t => t.id === id); if (!task) return;
    const nextDone = !task.done;
    const { error } = await supabase.from("tasks").update({ done: nextDone }).eq("id", id).eq("user_id", user!.id);
    if (error) { setAuthError("Не удалось обновить задачу: " + error.message); return; }
    setTasks(prev => prev.map(t => t.id === id ? { ...t, done: nextDone } : t));
    if (nextDone && task.repeat_type !== "none") {
      const nextDate = nextRepeatDate(task.date, task.repeat_type, task.repeat_interval || 1);
      if (!task.repeat_until || nextDate <= task.repeat_until) {
        const nextId = crypto.randomUUID();
        const { data: nextRow, error: nextError } = await supabase.from("tasks").insert({ id:nextId, user_id:user!.id, title:task.title, description:task.description, task_date:nextDate, task_time:task.time, duration_minutes:task.duration_minutes, category:task.category, priority:task.priority, done:false, repeat_type:task.repeat_type, repeat_interval:task.repeat_interval, repeat_until:task.repeat_until }).select("id").single();
        if (nextError || !nextRow?.id) { setAuthError("Задача выполнена, но следующую повторяющуюся задачу не удалось создать: " + (nextError?.message || "нет подтверждения")); return; }
        setTasks(prev => [...prev, { ...task, id:nextId, date:nextDate, done:false, archivedAt:null }]);
      }
    }
  }
  async function remove(id: string) {
    const { error } = await supabase.from("tasks").delete().eq("id", id).eq("user_id", user!.id);
    if (error) { setAuthError("Не удалось удалить задачу: " + error.message); return; }
    setTasks(prev => prev.filter(t => t.id !== id));
  }
  async function connectGoogleCalendar() {
    setCalendarBusy(true); setCalendarMessage("");
    const { data, error } = await supabase.functions.invoke("google-calendar", { body: { action: "start" } });
    setCalendarBusy(false);
    if (error || !data?.url) {
      setCalendarMessage(data?.error || error?.message || "Не удалось начать подключение Google Calendar.");
      return;
    }
    window.location.assign(data.url);
  }
  async function syncGoogleCalendar(taskIds?: string[]) {
    const selectedTasks = taskIds ? tasks.filter(t => taskIds.includes(t.id)) : tasks;
    if (!selectedTasks.length) { setCalendarMessage("Нет задач для переноса."); return; }
    setCalendarBusy(true); setCalendarMessage("");
    const { data, error } = await supabase.functions.invoke("google-calendar", {
      body: {
        action: "sync",
        taskIds: taskIds || [],
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
      }
    });
    setCalendarBusy(false);
    if (error || data?.error) {
      setCalendarMessage(data?.error || error?.message || "Не удалось перенести задачи в Google Calendar.");
      return;
    }
    const failures = Array.isArray(data?.failures) ? data.failures : [];
    setCalendarMessage(`Готово! Синхронизировано задач: ${data?.synced ?? 0} из ${data?.total ?? selectedTasks.length}.${failures.length ? " Ошибки: " + failures.join("; ") : ""}`);
  }
  async function syncSingleTask(task: Task) {
    if (!calendarConnected) {
      await connectGoogleCalendar();
      return;
    }
    if (taskSyncingId) return;
    setTaskSyncingId(task.id);
    setTaskSyncErrors(prev => ({ ...prev, [task.id]: "" }));
    const { data, error } = await supabase.functions.invoke("google-calendar", {
      body: {
        action: "sync",
        taskIds: [task.id],
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
      }
    });
    setTaskSyncingId("");
    if (error || data?.error) {
      const message = data?.error || error?.message || "Не удалось синхронизировать задачу.";
      setTaskSyncErrors(prev => ({ ...prev, [task.id]: message }));
      setCalendarMessage(message);
      return;
    }
    const failures = Array.isArray(data?.failures) ? data.failures : [];
    if (Number(data?.synced) === 1 && failures.length === 0) {
      setSyncedTaskIds(prev => prev.includes(task.id) ? prev : [...prev, task.id]);
      setTaskSyncErrors(prev => ({ ...prev, [task.id]: "" }));
    } else {
      const message = failures[0] || "Google Calendar не подтвердил перенос задачи.";
      setTaskSyncErrors(prev => ({ ...prev, [task.id]: message }));
    }
  }

  async function disconnectGoogleCalendar() {
    if (!window.confirm("Отключить Google Calendar от Мой Планнер?")) return;
    setCalendarBusy(true);
    const { data, error } = await supabase.functions.invoke("google-calendar", { body: { action: "disconnect" } });
    setCalendarBusy(false);
    if (error || data?.error) {
      setCalendarMessage(data?.error || error?.message || "Не удалось отключить Google Calendar.");
      return;
    }
    setCalendarConnected(false); setCalendarEmail("");
    setCalendarMessage("Google Calendar отключён. Ранее созданные события останутся в Google Calendar.");
  }

  if (authLoading) return <div className="auth-screen"><div className="auth-card"><div className="brand-icon"><CalendarCheck2 size={21}/></div><h1>Мой Планнер</h1><p>Загружаем твоё пространство…</p></div></div>;

  if (!user) return <div className="auth-screen"><button className="theme-toggle auth-theme-toggle" onClick={() => setTheme(theme === "light" ? "dark" : "light")} aria-label={theme === "light" ? "Включить тёмную тему" : "Включить светлую тему"}>{theme === "light" ? <Moon size={18}/> : <Sun size={18}/>}<span>{theme === "light" ? "Тёмная тема" : "Светлая тема"}</span></button><div className="auth-card">
    <div className="auth-brand"><div className="brand-icon"><CalendarCheck2 size={22}/></div><div><b>мой планнер</b><small>твой личный помощник</small></div></div>
    <div className="eyebrow">МОЙ ПЛАННЕР · ТВОЁ ПРОСТРАНСТВО ДЛЯ ПЛАНОВ</div>
    <h1>{authMode === "login" ? "Начни планировать своё время" : "Создай своё пространство"}</h1>
    <p className="auth-subtitle">{authMode === "login" ? "Войди в аккаунт или создай новый, чтобы собирать планы и задачи в одном месте." : "Зарегистрируйся, чтобы сохранять задачи и возвращаться к своим планам с любого устройства."}</p>
    <form onSubmit={submitAuth} className="auth-form">
      {authMode === "signup" && <label><span><UserRound size={15}/> Как тебя зовут?</span><input value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Твоё имя" required/></label>}
      <label><span><Mail size={15}/> Электронная почта</span><input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com" required autoComplete="email"/></label>
      <label><span><Lock size={15}/> Пароль</span><input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Не менее 6 символов" required minLength={6} autoComplete={authMode==="login"?"current-password":"new-password"}/></label>
      {authError && <div className="auth-alert error">{authError}</div>}
      {authMessage && <div className="auth-alert success">{authMessage}</div>}
      <button className="primary-btn auth-submit" type="submit">{authMode === "login" ? "Войти в аккаунт" : "Зарегистрироваться"}</button>
    </form>
    <div className="auth-divider"><span>или</span></div>
    <button className="google-btn" onClick={googleLogin}><b>G</b> Продолжить с Google</button>
    <p className="auth-switch">{authMode === "login" ? "Ещё нет аккаунта?" : "Уже есть аккаунт?"} <button onClick={()=>{setAuthMode(authMode==="login"?"signup":"login");setAuthError("");setAuthMessage("");}}>{authMode==="login"?"Зарегистрироваться":"Войти"}</button></p>
    <p className="auth-privacy">Твои задачи доступны только в твоём аккаунте.</p>
  </div></div>;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><CalendarCheck2 size={21}/></div><div><b>мой планнер</b><small>твой личный помощник</small></div></div>
      <div className="nav-caption">МЕНЮ</div>
      <button className="nav-item nav-parent" onClick={()=>setExpandedNav(expandedNav==="Задачи"?"":"Задачи")}><ListTodo size={18}/>Задачи<ChevronDown className={expandedNav==="Задачи"?"nav-chevron expanded":"nav-chevron"} size={15}/></button>
      {expandedNav==="Задачи"&&<div className="nav-submenu">{[{name:"Сегодня",label:"Сегодня"},{name:"Все задачи",label:"Все задачи"},{name:"Запланировано",label:"Будущие задачи"},{name:"Пропущенные",label:"Пропущенные"},{name:"Архив",label:"Архив"}].map(item=><button key={item.name} className={active===item.name?"nav-subitem selected":"nav-subitem"} onClick={()=>setActive(item.name)}>{item.label}</button>)}</div>}
      <button className="nav-item nav-parent" onClick={()=>setExpandedNav(expandedNav==="Доски"?"":"Доски")}><Columns3 size={18}/>Доски<ChevronDown className={expandedNav==="Доски"?"nav-chevron expanded":"nav-chevron"} size={15}/></button>
      {expandedNav==="Доски"&&<div className="nav-submenu"><button className="nav-subitem" onClick={()=>{setBoardScope("personal");setSelectedBoardId(boards.find(b=>b.ownerId===user?.id)?.id||"");setActive("Доски");}}>Личные доски</button><button className="nav-subitem" onClick={()=>{setBoardScope("shared");setSelectedBoardId(boards.find(b=>b.ownerId!==user?.id)?.id||"");setActive("Доски");}}>Совместные доски</button></div>}
      <button className="nav-item nav-parent" onClick={()=>setExpandedNav(expandedNav==="Финансы"?"":"Финансы")}><Wallet size={18}/>Финансы<ChevronDown className={expandedNav==="Финансы"?"nav-chevron expanded":"nav-chevron"} size={15}/></button>
      {expandedNav==="Финансы"&&<div className="nav-submenu"><button className="nav-subitem" onClick={()=>{setFinanceView("overview");setActive("Финансы");}}>Обзор</button><button className="nav-subitem" onClick={()=>{setFinanceView("income");setActive("Финансы");}}>Доходы</button><button className="nav-subitem" onClick={()=>{setFinanceView("expenses");setActive("Финансы");}}>Расходы</button><button className="nav-subitem" onClick={()=>{setFinanceView("goals");setActive("Финансы");}}>Цели накоплений</button></div>}
      <button className="nav-item" onClick={()=>setActive("Календарь")}><CalendarRange size={18}/>Календарь</button>
      <button className="nav-item" onClick={()=>setActive("Мои смены")}><Clock3 size={18}/>Мои смены</button>
      <button className="nav-item" onClick={()=>setActive("Настройки")}><Settings size={18}/>Настройки приложения</button>
      <div className="sidebar-bottom"><div className="mini-card"><div className="mini-icon"><Sparkles size={17}/></div><b>Маленькие шаги — большие результаты</b><p>Планируй в своём ритме и отмечай каждый успех.</p></div><div className="profile"><div className="avatar">{(profileName[0]||"П").toUpperCase()}</div><div className="profile-details"><b>{profileName}</b><small>{user.email}</small></div><button className="logout-btn" onClick={logout} title="Выйти из аккаунта" aria-label="Выйти из аккаунта"><LogOut size={17}/></button></div></div>
    </aside>
    <main className="main">
      <header className="topbar"><div className="crumb">Моё пространство <span>/</span> <b>{active}</b></div><div className="topbar-actions"><button className="primary-btn top-add" data-onboarding-target="task-add" onClick={()=>setShowForm(true)}><Plus size={18}/> Новая задача</button></div></header>
      {(showOnboardingWelcome || onboardingStep !== null) && <div className={onboardingStep !== null ? "onboarding-backdrop onboarding-guided-backdrop" : "onboarding-backdrop"} role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        {showOnboardingWelcome ? <section className="onboarding-panel onboarding-welcome-panel">
          <div className="onboarding-kicker">MY PLANNER · ПЕРВОЕ ЗНАКОМСТВО</div>
          <h2 id="onboarding-title">Добро пожаловать в My Planner!</h2>
          <p>Сейчас мы покажем, как пользоваться планером, где находятся основные разделы и как собрать в одном месте задачи, расписание и финансы.</p>
          <div className="onboarding-question">Вы уже пользовались My Planner?</div>
          <div className="onboarding-choice-row"><button type="button" className="onboarding-primary" onClick={finishOnboarding}>Да, я уже знаком(а)</button><button type="button" className="onboarding-secondary" onClick={startOnboarding}>Нет, я впервые</button></div>
          <button type="button" className="onboarding-skip-welcome" onClick={finishOnboarding}>Пропустить обучение</button>
        </section> : onboardingStep !== null && <><section ref={onboardingPanelRef} className="onboarding-panel onboarding-tour-panel">
          <div className="onboarding-tour-top"><span className="onboarding-kicker">ЗНАКОМСТВО С ПЛАНЕРОМ</span><span className="onboarding-counter">{onboardingStep + 1} / {onboardingSteps.length}</span></div>
          <div className="onboarding-progress"><span style={{width:`${((onboardingStep + 1) / onboardingSteps.length) * 100}%`}}/></div>
          <h2 id="onboarding-title">{onboardingSteps[onboardingStep].title}</h2>
          <p>{onboardingSteps[onboardingStep].description}</p>
          <div className="onboarding-action-hint"><span className="onboarding-hand">👆</span><span>{onboardingSteps[onboardingStep].action}</span></div>
          <div className="onboarding-tour-footer"><button type="button" className="onboarding-skip" onClick={finishOnboarding}>Пропустить обучение</button><div className="onboarding-navigation">{onboardingStep > 0 && <button type="button" className="onboarding-secondary" onClick={()=>goToOnboardingStep(onboardingStep - 1)}>Назад</button>}<button type="button" className="onboarding-primary" onClick={()=>onboardingStep === onboardingSteps.length - 1 ? finishOnboarding() : goToOnboardingStep(onboardingStep + 1)}>{onboardingStep === onboardingSteps.length - 1 ? "Завершить" : "Далее"}</button></div></div>
        </section>{onboardingGeometry && <><div className="onboarding-spotlight" style={{left:onboardingGeometry.target.left-7,top:onboardingGeometry.target.top-7,width:onboardingGeometry.target.width+14,height:onboardingGeometry.target.height+14}}/><svg className="onboarding-arrow" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="onboarding-arrow-head" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6" fill="none" stroke="currentColor" strokeWidth="1.5"/></marker></defs><path d={`M ${Math.max(3,Math.min(97,(onboardingGeometry.panel.left+onboardingGeometry.panel.width/2)/window.innerWidth*100))} ${Math.max(3,Math.min(97,(onboardingGeometry.panel.top+12)/window.innerHeight*100))} Q 50 50 ${Math.max(3,Math.min(97,(onboardingGeometry.target.left+onboardingGeometry.target.width/2)/window.innerWidth*100))} ${Math.max(3,Math.min(97,(onboardingGeometry.target.top+onboardingGeometry.target.height/2)/window.innerHeight*100))}`} fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2.5 2" markerEnd="url(#onboarding-arrow-head)"/></svg></>}</>}
      </div>}
      {authError && <div className="inline-error">{authError}<button onClick={()=>setAuthError("")}>×</button></div>}
      <>{active === "Сегодня" && <><section className="home-greeting"><div className="home-avatar">{(profileName || "М").trim().charAt(0).toUpperCase()}</div><div className="home-greeting-copy"><span>Привет,</span><b>{profileName.split(" ")[0] || "Юлия"}!</b></div><button className="home-settings" onClick={()=>setActive("Настройки")} aria-label="Настройки"><Settings size={21}/></button></section><section className="welcome-banner" data-onboarding-target="today-overview"><div className="welcome-banner-copy"><h1>Всё начинается<br/>с шага</h1><span className="banner-stroke"></span></div><button className="banner-arrow" onClick={()=>setShowForm(true)} aria-label="Добавить первую задачу"><ChevronRight size={22}/></button></section>
<div className="home-section-heading"><h2>Сегодня</h2><span>{new Date().toLocaleDateString("ru-RU",{day:"numeric",month:"short"})}</span><CalendarDays size={17}/></div><section className="stats home-stats"><div className="stat-card"><div className="stat-top"><CheckCircle2 size={19}/><span>ЗАДАЧ</span></div><strong>{todayTasks.length}</strong><small>на сегодня</small></div><div className="stat-card"><div className="stat-top"><Clock3 size={19}/><span>В ПРОЦЕССЕ</span></div><strong>{todayTasks.filter(t=>!t.done).length}</strong><small>ещё впереди</small></div><div className="stat-card"><div className="stat-top"><Target size={19}/><span>ВАЖНАЯ</span></div><strong>{todayTasks.filter(t=>t.priority==="Высокий").length}</strong><small>высокий приоритет</small></div></section></>}</>
      
      {active === "Уведомления" ? <section className="notifications-section">
        <div className="section-heading"><div><div className="eyebrow">ВАЖНОЕ НЕ ПОТЕРЯЕТСЯ</div><h2>Уведомления</h2></div>{unreadNotifications>0&&<button className="text-btn" onClick={markAllNotificationsRead}>Прочитать все</button>}</div>
        {notificationsLoading ? <div className="empty"><b>Загружаем уведомления…</b></div> : notifications.length===0 ? <div className="notification-empty"><div className="notification-empty-icon"><BellRing size={25}/></div><h3>Пока уведомлений нет</h3><p>Здесь будут появляться напоминания о приближающихся сроках и важные события в Планнере.</p></div> : <div className="notification-list">{notifications.map(item=><article className={`notification-item ${item.read_at?"is-read":""}`} key={item.id}><div className="notification-item-icon">{item.notification_type==="overdue"?<AlarmClock size={18}/>:<Bell size={18}/>}</div><div className="notification-item-content"><div className="notification-item-top"><b>{item.title}</b><time>{new Date(item.created_at).toLocaleString("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</time></div><p>{item.body}</p>{item.due_at&&<small>Срок: {new Date(item.due_at).toLocaleString("ru-RU",{day:"numeric",month:"long",hour:"2-digit",minute:"2-digit"})}</small>}</div>{!item.read_at&&<button className="notification-read-btn" onClick={()=>markNotificationRead(item.id)} title="Отметить прочитанным"><Check size={17}/></button>}</article>)}</div>}
      </section> : active === "Настройки" ? <section className="notification-settings-section">
        <div className="section-heading"><div><div className="eyebrow">ТВОЁ ПРОСТРАНСТВО · ТВОИ ПРАВИЛА</div><h2>Настройки приложения</h2><p className="finance-subtitle">Настрой My Planner под себя — от внешнего вида до напоминаний.</p></div></div>
        <div className="notification-settings-card settings-appearance-card" data-onboarding-target="settings-appearance"><div className="settings-card-heading"><span className="settings-section-icon"><Palette size={19}/></span><div><h3>Внешний вид</h3><p className="settings-card-description">Выбери оформление, в котором тебе комфортно работать.</p></div></div><div className="theme-options"><button type="button" className={theme==="light"?"theme-option selected":"theme-option"} onClick={()=>setTheme("light")}><span className="theme-preview theme-preview-light"><Sun size={21}/><i/><i/><i/></span><span><b>Светлая тема</b><small>Тёплая и спокойная</small></span>{theme==="light"&&<CheckCircle2 size={18}/>}</button><button type="button" className={theme==="dark"?"theme-option selected":"theme-option"} onClick={()=>setTheme("dark")}><span className="theme-preview theme-preview-dark"><Moon size={21}/><i/><i/><i/></span><span><b>Тёмная тема</b><small>Графитовая и мягкая</small></span>{theme==="dark"&&<CheckCircle2 size={18}/>}</button></div><p className="settings-local-note">Выбор темы сохраняется на этом устройстве.</p></div>
        <div className="settings-intro"><div className="settings-intro-icon"><BellRing size={20}/></div><div><b>Напоминания о важных сроках</b><p>Выбери, как Планнеру напоминать о задачах. Настройки сохраняются в твоём аккаунте.</p></div></div>
        <div className="notification-settings-card" data-onboarding-target="reminders-settings"><h3>Каналы уведомлений</h3>
          <label className="notification-setting-row"><span className="notification-setting-icon"><Bell size={18}/></span><span className="notification-setting-copy"><b>Внутри Планнера</b><small>Центр уведомлений в приложении</small></span><input type="checkbox" checked={notificationPrefs.in_app_enabled} onChange={e=>setNotificationPrefs(p=>({...p,in_app_enabled:e.target.checked}))}/></label>
          <div className="notification-setting-row"><span className="notification-setting-icon"><Mail size={18}/></span><span className="notification-setting-copy"><b>На электронную почту</b><small>Письма о приближающихся сроках</small></span><span className="notification-coming-soon">Скоро</span></div>
          <div className="notification-setting-row"><span className="notification-setting-icon"><Smartphone size={18}/></span><span className="notification-setting-copy"><b>Push на устройство</b><small>Уведомления, даже когда Планнер закрыт</small></span><span className="notification-coming-soon">Скоро</span></div>
          <label className="notification-setting-row"><span className="notification-setting-icon"><CalendarCheck2 size={18}/></span><span className="notification-setting-copy"><b>Google Calendar</b><small>Напоминания в событиях календаря</small></span><input type="checkbox" checked={notificationPrefs.google_calendar_enabled} onChange={e=>setNotificationPrefs(p=>({...p,google_calendar_enabled:e.target.checked}))}/></label>
        </div>
        <div className="notification-settings-card"><h3>Когда напоминать</h3><p className="settings-card-description">Интервал по умолчанию для новых задач и карточек с дедлайном.</p><div className="reminder-choice-grid">{[{value:0,label:"В момент срока"},{value:15,label:"За 15 минут"},{value:30,label:"За 30 минут"},{value:60,label:"За 1 час"},{value:180,label:"За 3 часа"},{value:1440,label:"За 1 день"},{value:4320,label:"За 3 дня"}].map(option=><button type="button" key={option.value} className={notificationPrefs.default_reminder_minutes===option.value?"reminder-choice selected": "reminder-choice"} onClick={()=>setNotificationPrefs(p=>({...p,default_reminder_minutes:option.value}))}>{option.label}</button>)}</div></div>
        <div className="notification-settings-footer"><span>{notificationMessage || "Изменения вступят в силу после сохранения."}</span><button className="primary-btn" disabled={notificationSaving} onClick={saveNotificationPreferences}>{notificationSaving?"Сохраняем…":"Сохранить настройки"}</button></div>
        <p className="notification-settings-note">Пока это настройки каналов и интервала. Автоматическая отправка напоминаний будет включена после настройки серверного расписания — сайт не должен быть открыт, чтобы напоминание сработало.</p>\n         <div className="notification-settings-card"><div className="finance-panel-heading"><div><h3>Центр уведомлений</h3><span>{unreadNotifications ? unreadNotifications+" непрочитанных" : "Все просмотрено"}</span></div>{unreadNotifications>0&&<button className="text-btn" onClick={markAllNotificationsRead}>Прочитать все</button>}</div>{notificationsLoading?<div className="empty"><b>Загружаем уведомления…</b></div>:notifications.length===0?<p className="settings-card-description">Пока уведомлений нет. Здесь будут появляться напоминания и важные события.</p>:<div className="notification-list">{notifications.slice(0,8).map(item=><article className={"notification-item "+(item.read_at?"is-read":"")} key={item.id}><div className="notification-item-icon">{item.notification_type==="overdue"?<AlarmClock size={18}/>:<Bell size={18}/>}</div><div className="notification-item-content"><div className="notification-item-top"><b>{item.title}</b><time>{new Date(item.created_at).toLocaleString("ru-RU",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</time></div><p>{item.body}</p></div>{!item.read_at&&<button className="notification-read-btn" onClick={()=>markNotificationRead(item.id)} title="Отметить прочитанным"><Check size={17}/></button>}</article>)}</div>}</div>
        <div className="notification-settings-card settings-learning-card"><div className="settings-card-heading"><span className="settings-section-icon"><BellRing size={19}/></span><div><h3>Знакомство с My Planner</h3><p className="settings-card-description">Можно в любой момент повторить короткую экскурсию по основным разделам.</p></div></div><button type="button" className="secondary-btn" onClick={startOnboarding}>Пройти обучение ещё раз</button></div>
      </section> : active === "Финансы" ? <section className="finance-section">
        <div className="section-heading"><div><div className="eyebrow">ДЕНЬГИ ПОД КОНТРОЛЕМ</div><h2>Финансы</h2><p className="finance-subtitle">Доходы, расходы и накопления в одном месте · суммы в рублях</p><div className="finance-view-tabs">{[{value:"overview",label:"Обзор"},{value:"income",label:"Доходы"},{value:"expenses",label:"Расходы"},{value:"goals",label:"Цели накоплений"}].map(item=><button key={item.value} className={financeView===item.value?"selected":""} onClick={()=>setFinanceView(item.value as any)}>{item.label}</button>)}</div></div><div className="finance-heading-actions"><button className="secondary-btn" onClick={()=>setShowGoalForm(true)}><PiggyBank size={17}/> Цель</button><button className="primary-btn" data-onboarding-target="finance-add" onClick={()=>openFinanceForm()}><Plus size={17}/> Операция</button></div></div>
        <div className="finance-month-control"><label>Период<input type="month" value={financeMonth} onChange={e=>setFinanceMonth(e.target.value)}/></label><span>{new Intl.DateTimeFormat("ru-RU",{month:"long",year:"numeric"}).format(new Date(financeMonth+"-01T12:00:00"))}</span></div>
        <div className="finance-summary-grid">
          <article className="finance-summary-card balance"><span>ФАКТИЧЕСКИЙ БАЛАНС</span><strong>{formatMoney(financeActualIncome-financeActualExpenses)}</strong><small>Доходы минус расходы</small></article>
          <article className="finance-summary-card income"><span><ArrowDownCircle size={16}/> ДОХОДЫ · ФАКТ</span><strong>{formatMoney(financeActualIncome)}</strong><small>Получено за месяц</small></article>
          <article className="finance-summary-card expense"><span><ArrowUpCircle size={16}/> РАСХОДЫ · ФАКТ</span><strong>{formatMoney(financeActualExpenses)}</strong><small>Потрачено за месяц</small></article>
          <article className="finance-summary-card planned"><span>ОЖИДАЕТСЯ</span><strong>{formatMoney(financePlannedIncome-financePlannedExpenses)}</strong><small>Планируемый доход минус расходы</small></article>
        </div>
        <div className="finance-two-column">
          {financeView!=="goals"&&<section className="finance-panel"><div className="finance-panel-heading"><div><h3>Операции</h3><span>{financeMonthRows.length} записей за месяц</span></div><button className="text-btn" onClick={()=>openFinanceForm()}>Добавить</button></div>
            {financeVisibleRows.length===0?<div className="finance-empty"><Wallet size={24}/><b>Пока нет операций</b><span>Добавь доход или расход. Оплата по сменам с указанной ставкой появится здесь автоматически.</span><button className="primary-btn" onClick={()=>openFinanceForm()}><Plus size={16}/> Добавить операцию</button></div>:<div className="finance-transaction-list">{financeVisibleRows.map(item=><article className={"finance-transaction-row "+item.entry_type} key={item.id} onClick={()=>openFinanceForm(item)}><div className="finance-transaction-icon">{item.entry_type==="income"?<ArrowDownCircle size={19}/>:<ArrowUpCircle size={19}/>}</div><div className="finance-transaction-main"><b>{item.title}</b><span>{item.category} · {new Date(item.transaction_date+"T12:00:00").toLocaleDateString("ru-RU",{day:"numeric",month:"short"})}{item.source_shift_id?" · Смена":""}</span><small>{item.status==="planned"?"Планируемая":"Фактическая"} · {item.is_paid?(item.entry_type==="income"?"Получено":"Оплачено"):"Ожидает оплаты"}</small></div><strong className="finance-amount">{item.entry_type==="income"?"+":"−"}{formatMoney(item.amount)}</strong><div className="finance-row-actions">{item.status==="planned"?<button type="button" onClick={e=>{e.stopPropagation();updateFinanceTransaction(item.id,{status:"actual",is_paid:true});}} title="Зафиксировать как факт"><Check size={15}/></button>:!item.is_paid?<button type="button" onClick={e=>{e.stopPropagation();updateFinanceTransaction(item.id,{is_paid:true});}} title="Отметить оплаченным"><Check size={15}/></button>:null}<button type="button" onClick={e=>{e.stopPropagation();deleteFinanceTransaction(item.id);}} title="Удалить запись"><Trash2 size={15}/></button></div></article>)}</div>}
          </section>}
          {financeView!=="income"&&financeView!=="expenses"&&<section className="finance-panel"><div className="finance-panel-heading"><div><h3>Финансовые цели</h3><span>{financeGoals.length} целей</span></div><button className="text-btn" onClick={()=>setShowGoalForm(true)}>Новая цель</button></div>
            {financeGoals.length===0?<div className="finance-empty"><PiggyBank size={24}/><b>Создай первую цель</b><span>Например, резерв, отпуск, техника или крупная покупка. Прогресс можно пополнять вручную.</span><button className="secondary-btn" onClick={()=>setShowGoalForm(true)}><Plus size={16}/> Создать цель</button></div>:<div className="finance-goal-list">{financeGoals.map(goal=>{const progress=Math.min(100,goal.target_amount>0?goal.current_amount/goal.target_amount*100:0);return <article className="finance-goal-card" key={goal.id}><div className="finance-goal-top"><div><b>{goal.title}</b><span>{goal.category}{goal.target_date?" · до "+new Date(goal.target_date+"T12:00:00").toLocaleDateString("ru-RU",{day:"numeric",month:"short",year:"numeric"}):""}</span></div><button onClick={()=>deleteFinanceGoal(goal.id)} aria-label="Удалить цель"><Trash2 size={15}/></button></div><div className="finance-goal-progress"><span style={{width:progress+"%"}}/></div><div className="finance-goal-bottom"><b>{formatMoney(goal.current_amount)}</b><span>из {formatMoney(goal.target_amount)} · {Math.round(progress)}%</span></div><button className="finance-contribute-btn" onClick={()=>contributeToGoal(goal)}><Plus size={15}/> Пополнить цель</button></article>})}</div>}
          </section>}
        </div>
        <p className="finance-footnote">Планируемый заработок по сменам рассчитывается автоматически по длительности смены за вычетом перерыва и указанной ставки. Изменение смены обновляет плановую запись. Фактические суммы можно зафиксировать отдельно.</p>
      </section> : active === "Доски" ? <section className="boards-section">
        <div className="section-heading"><div><div className="eyebrow">ПРОЕКТЫ И ИДЕИ В ОДНОМ МЕСТЕ</div><h2>{boardScope==="personal"?"Личные доски":"Совместные доски"}</h2><div className="finance-view-tabs"><button className={boardScope==="personal"?"selected":""} onClick={()=>{setBoardScope("personal");setSelectedBoardId(boards.find(b=>b.ownerId===user?.id)?.id||"");}}>Личные</button><button className={boardScope==="shared"?"selected":""} onClick={()=>{setBoardScope("shared");setSelectedBoardId(boards.find(b=>b.ownerId!==user?.id)?.id||"");}}>Совместные</button></div></div><button className="primary-btn" data-onboarding-target="boards-create" onClick={()=>setShowBoardForm(true)}><FolderPlus size={17}/> Создать доску</button></div>
        {boardsLoading ? <div className="empty"><b>Загружаем доски…</b></div> : visibleBoards.length===0 ? <div className="boards-empty"><div className="boards-empty-icon"><Columns3 size={25}/></div><h3>Создай первую доску</h3><p>Разложи проекты по этапам, собирай идеи и связывай карточки с задачами планнера.</p><button className="primary-btn" onClick={()=>setShowBoardForm(true)}><Plus size={17}/> Новая доска</button></div> : <>
          <div className="board-switcher">{visibleBoards.map(board=><button key={board.id} className={selectedBoardId===board.id?"board-chip active":"board-chip"} onClick={()=>setSelectedBoardId(board.id)}><span className="board-chip-dot"/>{board.title}</button>)}</div>
          {(()=>{const board=boards.find(b=>b.id===selectedBoardId);if(!board)return null;return <div className="board-workspace"><div className="board-heading"><div><div className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</div><h3>{board.title}</h3>{board.description&&<p>{board.description}</p>}<div className="board-members-strip"><span className="board-member-pill owner">{"Владелец доски"}</span>{boardMembers.map(member=><span className={`board-member-pill ${member.status==="pending"?"pending":""}`} key={member.id} title={member.email}>{member.email}{member.status==="pending"?" · ожидает входа":""}{board.ownerId===user?.id&&<button type="button" onClick={()=>removeBoardMember(member.id)} aria-label={`Удалить ${member.email}`}>×</button>}</span>)}</div></div><div className="board-heading-actions">{board.ownerId===user?.id&&<><button className="board-invite-btn" onClick={()=>setShowInviteForm(true)}><Mail size={15}/> Пригласить</button><button className="board-delete-btn" onClick={()=>deleteBoard(board.id)} title="Удалить доску"><Trash2 size={16}/></button></>}</div></div>
            <div className="kanban-scroll"><div className="kanban-board">{board.columns.map(column=><div className="kanban-column" key={column.id} onDragOver={e=>e.preventDefault()} onDrop={()=>moveBoardCard(column.id)}>
              <div className="kanban-column-head"><div><b>{column.title}</b><span>{column.cards.length}</span></div><div className="kanban-column-actions"><button onClick={()=>renameBoardColumn(column.id)} title="Переименовать колонку"><Pencil size={13}/></button><button onClick={()=>deleteBoardColumn(column.id)} title="Удалить колонку"><Trash2 size={13}/></button><button onClick={()=>openNewCard(column.id)} aria-label="Добавить карточку"><Plus size={17}/></button></div></div>
              <div className="kanban-cards">{column.cards.map(card=>{const linked=tasks.find(t=>t.id===card.taskId);return <article className={`kanban-card ${card.done?"is-complete":""}`} key={card.id} draggable onDragStart={()=>setDraggedCardId(card.id)} onDragEnd={()=>setDraggedCardId("")} onClick={()=>openEditCard(column.id,card)}><div className="kanban-card-top"><GripVertical size={14}/>{linked&&<span className="linked-task-label"><Link2 size={11}/> Задача</span>}</div><div className="kanban-card-title-row"><button type="button" className="kanban-card-check" onClick={e=>{e.stopPropagation();toggleBoardCardDone(column.id,card.id);}} aria-label={card.done?"Вернуть задачу в работу":"Отметить задачу выполненной"} title={card.done?"Вернуть в работу":"Отметить выполненной"}>{card.done?<CheckCircle2 size={19}/>:<Circle size={19}/>}</button><b>{card.title}</b></div>{card.description&&<p>{card.description}</p>}{card.dueDate&&<div className="kanban-card-due"><CalendarDays size={12}/><span>{new Date(card.dueDate+"T00:00:00").toLocaleDateString("ru-RU",{day:"numeric",month:"short"})} · {card.dueTime || "12:00"}</span></div>}{card.assigneeId&&<div className="kanban-card-assignee"><UserRound size={12}/><span>{boardMembers.find(m=>m.user_id===card.assigneeId)?.email || (card.assigneeId===board.ownerId?"Владелец доски":"Участник")}</span></div>}{linked&&<div className="kanban-linked-task"><span>{linked.title}</span><small>{new Date(linked.date+"T00:00:00").toLocaleDateString("ru-RU",{day:"numeric",month:"short"})} · {linked.time}</small></div>}</article>;})}</div>
              <button className="kanban-add-card" onClick={()=>openNewCard(column.id)}><Plus size={15}/> Добавить карточку</button>
            </div>)}
            <form className="kanban-add-column" onSubmit={e=>{e.preventDefault();addBoardColumn();}}><input value={newColumnTitle} onChange={e=>setNewColumnTitle(e.target.value)} placeholder="Название новой колонки"/><button type="submit" disabled={!newColumnTitle.trim()||boardBusy}><Plus size={16}/> Добавить</button></form>
            </div></div>
            <div className="board-footnote">{boardBusy?"Сохраняем изменения…":"Перетаскивай карточки между колонками. Нажми на карточку, чтобы изменить её или связать с задачей."}</div>
          </div>;})()}
        </>}
      </section> : active === "Мои смены" ? <section className="tasks-section">
        <div className="section-heading"><div><div className="eyebrow">РАБОЧЕЕ ВРЕМЯ В ОДНОМ МЕСТЕ</div><h2>Мои смены</h2></div><button className="primary-btn" data-onboarding-target="shift-add" onClick={openNewWorkShift}><Plus size={17}/> Добавить смену</button></div>
        <div className="shift-summary-grid"><div className="stat-card"><div className="stat-top"><Clock3 size={18}/><span>ВСЕГО СМЕН</span></div><strong>{workShifts.length}</strong><small>в расписании</small></div><div className="stat-card"><div className="stat-top"><CalendarDays size={18}/><span>В ЭТОМ МЕСЯЦЕ</span></div><strong>{workShifts.filter(s=>s.shift_date.slice(0,7)===today.slice(0,7)).length}</strong><small>запланировано</small></div></div>
        <div className="shift-list">{workShifts.length===0 ? <div className="empty"><div><Clock3 size={25}/></div><b>Смен пока нет</b><span>Добавь первую смену. Она появится в этом списке и будет учитываться в общем расписании.</span><button className="primary-btn" onClick={openNewWorkShift}><Plus size={17}/> Добавить смену</button></div> : <div className="shift-groups">
          <details className="shift-group" open><summary><span>Сегодня</span><b>{todayShifts.length}</b><ChevronDown size={17}/></summary>{todayShifts.length ? todayShifts.map(shift=>{ <article className="shift-row" key={shift.id} onClick={()=>openEditWorkShift(shift)} role="button" tabIndex={0} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openEditWorkShift(shift)}}}><div className="shift-date-badge"><b>{new Date(shift.shift_date+"T12:00:00").getDate()}</b><small>{new Intl.DateTimeFormat("ru-RU",{month:"short"}).format(new Date(shift.shift_date+"T12:00:00"))}</small></div><div className="shift-main"><b>{shift.title}</b><div className="shift-meta"><span><Clock3 size={13}/>{shift.start_time}–{shift.end_time}{shift.end_date!==shift.shift_date?" · следующий день":""}</span>{shift.workplace&&<span>{shift.workplace}</span>}<span>Перерыв: {shift.break_minutes} мин.</span></div>{shift.notes&&<p>{shift.notes}</p>}</div><div className="shift-pay">{shift.pay_type==="hourly"?<><b>{shift.hourly_rate?.toLocaleString("ru-RU")} ₽/ч</b><small>почасовая оплата</small></>:shift.pay_type==="per_shift"?<><b>{shift.shift_rate?.toLocaleString("ru-RU")} ₽</b><small>за смену</small></>:<small>Оплата не указана</small>}</div><button className="delete-btn" onClick={e=>{e.stopPropagation();deleteWorkShift(shift.id)}} aria-label="Удалить смену"><Trash2 size={17}/></button></article> }):<p className="shift-group-empty">На сегодня смен нет.</p>}</details>
          <details className="shift-group" open><summary><span>Предстоящие</span><b>{upcomingShifts.length}</b><ChevronDown size={17}/></summary>{upcomingShifts.length ? upcomingShifts.map(shift=>{ <article className="shift-row" key={shift.id} onClick={()=>openEditWorkShift(shift)} role="button" tabIndex={0} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openEditWorkShift(shift)}}}><div className="shift-date-badge"><b>{new Date(shift.shift_date+"T12:00:00").getDate()}</b><small>{new Intl.DateTimeFormat("ru-RU",{month:"short"}).format(new Date(shift.shift_date+"T12:00:00"))}</small></div><div className="shift-main"><b>{shift.title}</b><div className="shift-meta"><span><Clock3 size={13}/>{shift.start_time}–{shift.end_time}{shift.end_date!==shift.shift_date?" · следующий день":""}</span>{shift.workplace&&<span>{shift.workplace}</span>}<span>Перерыв: {shift.break_minutes} мин.</span></div>{shift.notes&&<p>{shift.notes}</p>}</div><div className="shift-pay">{shift.pay_type==="hourly"?<><b>{shift.hourly_rate?.toLocaleString("ru-RU")} ₽/ч</b><small>почасовая оплата</small></>:shift.pay_type==="per_shift"?<><b>{shift.shift_rate?.toLocaleString("ru-RU")} ₽</b><small>за смену</small></>:<small>Оплата не указана</small>}</div><button className="delete-btn" onClick={e=>{e.stopPropagation();deleteWorkShift(shift.id)}} aria-label="Удалить смену"><Trash2 size={17}/></button></article> }):<p className="shift-group-empty">Будущих смен пока нет.</p>}</details>
          <details className="shift-group"><summary><span>Прошедшие</span><b>{pastShifts.length}</b><ChevronDown size={17}/></summary>{pastShifts.length ? pastShifts.map(shift=>{ <article className="shift-row" key={shift.id} onClick={()=>openEditWorkShift(shift)} role="button" tabIndex={0} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openEditWorkShift(shift)}}}><div className="shift-date-badge"><b>{new Date(shift.shift_date+"T12:00:00").getDate()}</b><small>{new Intl.DateTimeFormat("ru-RU",{month:"short"}).format(new Date(shift.shift_date+"T12:00:00"))}</small></div><div className="shift-main"><b>{shift.title}</b><div className="shift-meta"><span><Clock3 size={13}/>{shift.start_time}–{shift.end_time}{shift.end_date!==shift.shift_date?" · следующий день":""}</span>{shift.workplace&&<span>{shift.workplace}</span>}<span>Перерыв: {shift.break_minutes} мин.</span></div>{shift.notes&&<p>{shift.notes}</p>}</div><div className="shift-pay">{shift.pay_type==="hourly"?<><b>{shift.hourly_rate?.toLocaleString("ru-RU")} ₽/ч</b><small>почасовая оплата</small></>:shift.pay_type==="per_shift"?<><b>{shift.shift_rate?.toLocaleString("ru-RU")} ₽</b><small>за смену</small></>:<small>Оплата не указана</small>}</div><button className="delete-btn" onClick={e=>{e.stopPropagation();deleteWorkShift(shift.id)}} aria-label="Удалить смену"><Trash2 size={17}/></button></article> }):<p className="shift-group-empty">Прошедших смен пока нет.</p>}</details>
        </div>}</div>
      </section> : active === "Календарь" ? <section className="calendar-section" data-onboarding-target="calendar-view"><div className="section-heading"><div><div className="eyebrow">ТВОЁ ВРЕМЯ ПОД КОНТРОЛЕМ</div><h2>Календарь</h2></div><button className="primary-btn" onClick={()=>{setDate(selectedDate);setShowForm(true);}}><Plus size={17}/> Новая задача</button></div><div className="calendar-toolbar"><div className="calendar-month-title"><button className="calendar-arrow" onClick={()=>{const d=new Date(selectedDay);d.setMonth(d.getMonth()-1);setSelectedDate(toDateKey(d));}} aria-label="Предыдущий период"><ChevronLeft size={19}/></button><b>{new Intl.DateTimeFormat("ru-RU",{month:"long",year:"numeric"}).format(selectedDay)}</b><button className="calendar-arrow" onClick={()=>{const d=new Date(selectedDay);d.setMonth(d.getMonth()+1);setSelectedDate(toDateKey(d));}} aria-label="Следующий период"><ChevronRight size={19}/></button><button className="calendar-today" onClick={()=>setSelectedDate(today)}>Сегодня</button></div><div className="calendar-modes">{(["Месяц","Неделя","День"] as const).map(mode=><button key={mode} className={calendarMode===mode?"mode-active":""} onClick={()=>setCalendarMode(mode)}>{mode}</button>)}</div></div>{calendarMode==="Месяц" ? <div className="month-calendar"><div className="weekday-row">{["Пн","Вт","Ср","Чт","Пт","Сб","Вс"].map(day=><span key={day}>{day}</span>)}</div><div className="month-grid">{monthDays.map(day=>{const key=toDateKey(day);const dayTasks=tasks.filter(t=>!t.archivedAt&&t.date===key).sort((a,b)=>a.time.localeCompare(b.time));const dayShifts=workShifts.filter(s=>s.shift_date===key||s.end_date===key);return <button key={key} className={`month-cell ${day.getMonth()!==selectedDay.getMonth()?"outside-month":""} ${key===today?"is-today":""} ${key===selectedDate?"is-selected":""}`} onClick={()=>setSelectedDate(key)}><span className="month-day-number">{day.getDate()}</span><span className="month-events">{dayTasks.slice(0,3).map(t=><span key={t.id} className={`month-event ${t.done?"event-done":""} ${taskConflicts(t,tasks).length?"month-event-conflict":""}`} title={taskConflicts(t,tasks).length?"Есть пересечение по времени":t.title}><i/>{t.title}</span>)}{dayTasks.length>3&&<small>+ ещё {dayTasks.length-3}</small>}{dayShifts.length>0&&<span className="month-shift-event"><i/>{dayShifts.length} смен</span>}</span></button>;})}</div></div> : calendarMode==="Неделя" ? <div className="week-calendar"><div className="week-days">{weekDays.map(day=>{const key=toDateKey(day);return <button key={key} className={`week-day ${key===selectedDate?"is-selected":""} ${key===today?"is-today":""}`} onClick={()=>setSelectedDate(key)}><small>{new Intl.DateTimeFormat("ru-RU",{weekday:"short"}).format(day)}</small><b>{day.getDate()}</b><span>{tasks.filter(t=>t.date===key).length} задач</span></button>;})}</div><div className="selected-day-panel"><h3>{new Intl.DateTimeFormat("ru-RU",{weekday:"long",day:"numeric",month:"long"}).format(selectedDay)}</h3>{selectedDayShifts.map(shift=><div className="calendar-shift" key={shift.id}><b><Clock3 size={14}/> {shift.start_time}–{shift.end_time}</b><span>{shift.title}{shift.workplace?" · "+shift.workplace:""}{shift.end_date!==shift.shift_date?" · ночная смена":""}</span></div>)}{selectedDayTasks.length?selectedDayTasks.map(t=><div onClick={()=>openTaskEditor(t)} title="Открыть задачу для редактирования" style={{cursor:"pointer"}} className={`calendar-task ${t.done?"event-done":""}`} key={t.id}><time>{t.time}–{taskEndTime(t.time,t.duration_minutes)}</time><span>{t.title}</span><small>{formatDuration(t.duration_minutes)} · {t.category}{taskConflicts(t,tasks).length>0?" · Конфликт по времени":""}</small><button onClick={e=>{e.stopPropagation();toggle(t.id);}}>{t.done?"Вернуть":"Готово"}</button></div>):<p className="calendar-empty">На этот день задач пока нет.</p>}<button className="calendar-add-inline" onClick={()=>{setDate(selectedDate);setShowForm(true);}}><Plus size={16}/> Добавить задачу на этот день</button></div></div> : <div className="day-calendar"><div className="day-heading"><div><small>ВЫБРАННЫЙ ДЕНЬ</small><h3>{new Intl.DateTimeFormat("ru-RU",{weekday:"long",day:"numeric",month:"long"}).format(selectedDay)}</h3></div><input aria-label="Выбрать дату" type="date" value={selectedDate} onChange={e=>setSelectedDate(e.target.value)}/></div>{selectedDayShifts.map(shift=><div className="calendar-shift day-shift" key={shift.id}><b><Clock3 size={14}/> {shift.start_time}–{shift.end_time}</b><span>{shift.title}{shift.workplace?" · "+shift.workplace:""}{shift.end_date!==shift.shift_date?" · заканчивается на следующий день":""}</span></div>)}{Array.from({length:24},(_,hour)=>{const hourTasks=selectedDayTasks.filter(t=>Number(t.time.split(":")[0])===hour);return <div className="hour-row" key={hour}><time>{String(hour).padStart(2,"0")}:00</time><div>{hourTasks.map(t=><div onClick={()=>openTaskEditor(t)} title="Открыть задачу для редактирования" style={{cursor:"pointer"}} className={`calendar-task ${t.done?"event-done":""}`} key={t.id}><b>{t.time}–{taskEndTime(t.time,t.duration_minutes)}</b><span>{t.title}</span><small>{formatDuration(t.duration_minutes)} · {t.category}{taskConflicts(t,tasks).length>0?" · Конфликт по времени":""}</small><button onClick={e=>{e.stopPropagation();toggle(t.id);}}>{t.done?"Вернуть":"Готово"}</button></div>)}</div></div>;})}<button className="calendar-add-inline" onClick={()=>{setDate(selectedDate);setShowForm(true);}}><Plus size={16}/> Добавить задачу на этот день</button></div>}<div className="google-calendar-info"><div className="google-calendar-mark">G</div><div className="google-calendar-copy"><b>Google Calendar</b><p>{calendarConnected ? `Подключён аккаунт: ${calendarEmail || "Google"}` : "Подключи любой Google-аккаунт отдельно от входа в Мой Планнер."}</p>{calendarMessage && <small className="google-calendar-message">{calendarMessage}</small>}<div className="google-calendar-actions">{calendarConnected ? <><button className="calendar-sync-btn" disabled={calendarBusy || tasks.length===0} onClick={()=>syncGoogleCalendar()}>{calendarBusy ? "Подожди…" : "Синхронизировать все задачи"}</button><button className="calendar-sync-btn secondary" disabled={calendarBusy || selectedDayTasks.length===0} onClick={()=>syncGoogleCalendar(selectedDayTasks.map(t=>t.id))}>Синхронизировать задачи дня</button><button className="calendar-disconnect-btn" disabled={calendarBusy} onClick={disconnectGoogleCalendar}>Отключить</button></> : <button className="calendar-sync-btn" disabled={calendarBusy} onClick={connectGoogleCalendar}>{calendarBusy ? "Подключаем…" : "Подключить Google Calendar"}</button>}</div></div></div></section> : <section className="tasks-section" key={active}><div className="section-heading"><div><div className="eyebrow">{active==="Пропущенные"?"ВЕРНИСЬ К ТОМУ, ЧТО ВАЖНО":active==="Архив"?"СОХРАНЁННЫЕ ЗАДАЧИ":"НЕБОЛЬШИЕ ДЕЛА — БОЛЬШОЙ ПРОГРЕСС"}</div><h2>{active==="Сегодня"?"Задачи на сегодня":active==="Запланировано"?"Будущие задачи":active==="Архив"?"Архив задач":active}</h2></div><button className="text-btn" onClick={()=>setActive("Все задачи")}>Все задачи <span>→</span></button></div>
        <div className="toolbar"><div className="search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Найти задачу..."/></div><div className="filters">{["Все","Активные","Выполнено"].map(f=><button key={f} onClick={()=>setFilter(f)} className={filter===f?"filter-active":""}>{f}</button>)}</div></div>
        <div className="task-list">{loadingTasks?<div className="empty"><div>⏳</div><b>Загружаем задачи…</b></div>:visible.length===0?<div className="empty"><div>🌱</div><b>{active==="Пропущенные"?"Пропущенных задач нет":active==="Архив"?"Архив пока пуст":"Пока здесь пусто"}</b><span>{active==="Пропущенные"?"Отлично! Все задачи выполнены вовремя или ещё впереди.":active==="Архив"?"Сюда попадут задачи, которые ты сам(а) отправишь в архив.":"Добавь задачу — и пусть день станет продуктивнее."}</span><button className="primary-btn" onClick={()=>setShowForm(true)}><Plus size={17}/> Добавить задачу</button></div>:visible.map((task,index)=><article onClick={()=>openTaskEditor(task)} title="Открыть задачу для редактирования" style={{animationDelay:`${Math.min(index*70,420)}ms`,cursor:"pointer"}} className={`task-row ${task.done?"is-done":""} ${isMissed(task)?"is-missed":""}`} key={task.id}><button className="check-btn" onClick={e=>{e.stopPropagation();toggle(task.id);}} aria-label={task.done?"Отменить выполнение":"Отметить выполненной"}>{task.done?<CheckCircle2 size={22}/>:<Circle size={22}/>}</button><div className="task-main"><b>{task.title}</b><div className="task-meta"><span><Clock3 size={13}/>{task.time} · {formatDuration(task.duration_minutes)}</span>{subtasks.some(s=>s.task_id===task.id)&&<span className="subtask-progress"><ListChecks size={13}/> {subtasks.filter(s=>s.task_id===task.id&&s.done).length}/{subtasks.filter(s=>s.task_id===task.id).length} подзадач</span>}<span className="category">{task.category}</span>{task.repeat_type!=="none"&&<span className="task-repeat-label">Повторяется</span>}<span className={`priority p-${task.priority}`}>{task.priority} приоритет</span>{taskConflicts(task,tasks).length>0&&<span className="schedule-conflict"><AlertTriangle size={13}/> Конфликт по времени</span>}{isMissed(task)&&<span className="missed-label">Пропущено</span>}{task.date!==today&&<span>{new Date(task.date+"T00:00:00").toLocaleDateString("ru-RU",{day:"numeric",month:"short"})}</span>}</div></div><button
          className={"task-google-sync" + (syncedTaskIds.includes(task.id) ? " is-synced" : "") + (taskSyncErrors[task.id] ? " has-error" : "")}
          onClick={e=>{e.stopPropagation();syncSingleTask(task);}}
          disabled={taskSyncingId === task.id}
          title={taskSyncErrors[task.id] || (syncedTaskIds.includes(task.id) ? "Обновить событие в Google Calendar" : calendarConnected ? "Синхронизировать с Google Calendar" : "Подключить Google Calendar")}
          aria-label={taskSyncErrors[task.id] ? "Повторить синхронизацию" : syncedTaskIds.includes(task.id) ? "Обновить в Google Calendar" : "Синхронизировать с Google Calendar"}
        >
          {taskSyncingId === task.id ? <Clock3 size={16}/> : <CalendarCheck2 size={16}/>}
          <span>{taskSyncingId === task.id ? "…" : syncedTaskIds.includes(task.id) ? "В календаре" : taskSyncErrors[task.id] ? "Повторить" : "В Google"}</span>
        </button>
        {active==="Архив" ? <button className="delete-btn" onClick={e=>{e.stopPropagation();restoreTask(task.id);}} aria-label="Восстановить задачу" title="Восстановить"><RotateCcw size={17}/></button> : <button className="delete-btn" onClick={e=>{e.stopPropagation();archiveTask(task.id);}} aria-label="Переместить в архив" title="В архив"><Archive size={17}/></button>}</article>)}</div>
      </section>}
      <footer>С любовью к твоему времени <span>✦</span> Мой Планнер</footer>
    </main>
    {showMobileMore&&<><button className="mobile-more-backdrop" aria-label="Закрыть меню" onClick={()=>setShowMobileMore(false)}/><div className="mobile-more-menu"><div className="mobile-more-title">РАЗДЕЛЫ</div><button className="mobile-menu-parent" onClick={()=>setExpandedNav(expandedNav==="Задачи"?"":"Задачи")}><ListTodo size={18}/> Задачи <ChevronDown size={15}/></button>{expandedNav==="Задачи"&&<div className="mobile-menu-sub">{[{name:"Сегодня",label:"Сегодня"},{name:"Все задачи",label:"Все задачи"},{name:"Запланировано",label:"Будущие задачи"},{name:"Пропущенные",label:"Пропущенные"},{name:"Архив",label:"Архив"}].map(item=><button key={item.name} onClick={()=>{setActive(item.name);setShowMobileMore(false);}}>{item.label}</button>)}</div>}<button className="mobile-menu-parent" onClick={()=>setExpandedNav(expandedNav==="Доски"?"":"Доски")}><Columns3 size={18}/> Доски <ChevronDown size={15}/></button>{expandedNav==="Доски"&&<div className="mobile-menu-sub"><button onClick={()=>{setBoardScope("personal");setSelectedBoardId(boards.find(b=>b.ownerId===user?.id)?.id||"");setActive("Доски");setShowMobileMore(false);}}>Личные доски</button><button onClick={()=>{setBoardScope("shared");setSelectedBoardId(boards.find(b=>b.ownerId!==user?.id)?.id||"");setActive("Доски");setShowMobileMore(false);}}>Совместные доски</button></div>}<button className="mobile-menu-parent" onClick={()=>setExpandedNav(expandedNav==="Финансы"?"":"Финансы")}><Wallet size={18}/> Финансы <ChevronDown size={15}/></button>{expandedNav==="Финансы"&&<div className="mobile-menu-sub">{[{value:"overview",label:"Обзор"},{value:"income",label:"Доходы"},{value:"expenses",label:"Расходы"},{value:"goals",label:"Цели накоплений"}].map(item=><button key={item.value} onClick={()=>{setFinanceView(item.value as any);setActive("Финансы");setShowMobileMore(false);}}>{item.label}</button>)}</div>}<button className="mobile-menu-parent" onClick={()=>setExpandedNav(expandedNav==="Мои смены"?"":"Мои смены")}><Clock3 size={18}/> Мои смены <ChevronDown size={15}/></button>{expandedNav==="Мои смены"&&<div className="mobile-menu-sub"><button onClick={()=>{setActive("Мои смены");setShowMobileMore(false);}}>Все смены</button><button onClick={()=>{setActive("Мои смены");setShowMobileMore(false);}}>Сегодня</button><button onClick={()=>{setActive("Мои смены");setShowMobileMore(false);}}>Предстоящие</button><button onClick={()=>{setActive("Мои смены");setShowMobileMore(false);}}>Прошедшие</button></div>}<button onClick={()=>{setActive("Настройки");setShowMobileMore(false);}}><Settings size={18}/> Настройки приложения</button><button onClick={()=>{setShowMobileMore(false);logout();}}><LogOut size={18}/> Выйти из аккаунта</button></div></>}
    <nav className="mobile-tabbar" aria-label="Основная навигация">
      <button className={`mobile-tab ${active==="Сегодня"?"tab-active":""}`} onClick={()=>{setActive("Сегодня");setShowMobileMore(false);}} aria-label="Сегодня"><span className="tab-icon"><LayoutDashboard size={20}/></span><small>Сегодня</small></button>
      <button className={`mobile-tab ${active==="Все задачи"?"tab-active":""}`} onClick={()=>{setActive("Все задачи");setShowMobileMore(false);}} aria-label="Задачи"><span className="tab-icon"><ListTodo size={20}/></span><small>Задачи</small></button>
      <button className={`mobile-tab ${active==="Календарь"?"tab-active":""}`} onClick={()=>{setActive("Календарь");setShowMobileMore(false);}} aria-label="Календарь"><span className="tab-icon"><CalendarRange size={20}/></span><small>Календарь</small></button>
      <button className="mobile-tab tab-create" onClick={()=>{setShowForm(true);setShowMobileMore(false);}} aria-label="Добавить задачу"><span className="tab-icon"><Plus size={22}/></span><small>Добавить</small></button>
      <button className={`mobile-tab ${showMobileMore||["Доски","Мои смены","Финансы","Запланировано","Пропущенные","Архив","Настройки"].includes(active)?"tab-active":""}`} onClick={()=>setShowMobileMore(v=>!v)} aria-label="Ещё"><span className="tab-icon"><MoreHorizontal size={21}/></span><small>Ещё</small></button>
    </nav>
    {showFinanceForm&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowFinanceForm(false)}}><form className="modal" onSubmit={saveFinanceTransaction}><div className="modal-head"><div><div className="eyebrow">ЛИЧНЫЙ БЮДЖЕТ</div><h2>{editingFinanceId?"Изменить операцию":"Новая операция"}</h2></div><button type="button" className="close-btn" onClick={()=>setShowFinanceForm(false)}><X/></button></div><label>Тип операции<select value={financeType} onChange={e=>{setFinanceType(e.target.value as "income"|"expense");setFinanceCategory(e.target.value==="income"?"Работа":"Другое");}}><option value="income">Доход</option><option value="expense">Расход</option></select></label><label>Название<input autoFocus required maxLength={160} value={financeTitle} onChange={e=>setFinanceTitle(e.target.value)} placeholder={financeType==="income"?"Например, зарплата":"Например, продукты"}/></label><div className="form-grid"><label>Сумма, ₽<input required type="number" min="0.01" step="0.01" value={financeAmount} onChange={e=>setFinanceAmount(e.target.value)} placeholder="0"/></label><label>Дата<input required type="date" value={financeDate} onChange={e=>setFinanceDate(e.target.value)}/></label></div><div className="form-grid"><label>Категория<select value={financeCategory} onChange={e=>setFinanceCategory(e.target.value)}>{(financeType==="income"?["Работа","Подработка","Бизнес","Подарки","Инвестиции","Другое"]:["Продукты","Дом","Транспорт","Здоровье","Обучение","Развлечения","Платежи","Покупки","Другое"]).map(x=><option key={x}>{x}</option>)}</select></label><label>Статус операции<select value={financeStatus} onChange={e=>{setFinanceStatus(e.target.value as "planned"|"actual");if(e.target.value==="planned")setFinancePaid(false);}}><option value="actual">Уже произошло</option><option value="planned">Запланировано</option></select></label><p className="finance-field-hint">Выбери «Уже произошло» для полученных денег или оплаченных расходов. «Запланировано» — для будущих поступлений и платежей.</p></div><label className="finance-paid-toggle"><input type="checkbox" checked={financePaid} onChange={e=>setFinancePaid(e.target.checked)}/>{financeType==="income"?"Деньги уже получены":"Операция уже оплачена"}</label><label>Комментарий<textarea value={financeNotes} onChange={e=>setFinanceNotes(e.target.value)} placeholder="Необязательная заметка"/></label><button className="primary-btn submit-btn" type="submit" disabled={financeSaving}><Wallet size={17}/>{financeSaving?"Сохраняем…":editingFinanceId?"Сохранить изменения":"Добавить операцию"}</button></form></div>}
    {showGoalForm&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowGoalForm(false)}}><form className="modal" onSubmit={addFinanceGoal}><div className="modal-head"><div><div className="eyebrow">НАКОПЛЕНИЯ</div><h2>Новая финансовая цель</h2></div><button type="button" className="close-btn" onClick={()=>setShowGoalForm(false)}><X/></button></div><label>Название цели<input autoFocus required maxLength={120} value={goalTitle} onChange={e=>setGoalTitle(e.target.value)} placeholder="Например, финансовая подушка"/></label><div className="form-grid"><label>Нужно накопить, ₽<input type="number" min="0.01" step="0.01" required value={goalTargetAmount} onChange={e=>setGoalTargetAmount(e.target.value)} placeholder="100000"/></label><label>Уже накоплено, ₽<input type="number" min="0" step="0.01" value={goalCurrentAmount} onChange={e=>setGoalCurrentAmount(e.target.value)}/></label></div><div className="form-grid"><label>Желаемая дата<input type="date" value={goalDate} onChange={e=>setGoalDate(e.target.value)}/></label><label>Категория<select value={goalCategory} onChange={e=>setGoalCategory(e.target.value)}>{["Накопления","Резерв","Покупка","Путешествие","Обучение","Другое"].map(x=><option key={x}>{x}</option>)}</select></label></div><label>Заметки<textarea value={goalNotes} onChange={e=>setGoalNotes(e.target.value)} placeholder="Для чего эта цель?"/></label><button className="primary-btn submit-btn" type="submit" disabled={goalSaving}><PiggyBank size={17}/>{goalSaving?"Сохраняем…":"Создать цель"}</button></form></div>}
    {showShiftForm&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowShiftForm(false)}}><form className="modal" onSubmit={addWorkShift}><div className="modal-head"><div><div className="eyebrow">РАБОЧЕЕ РАСПИСАНИЕ</div><h2>{editingShiftId?"Изменить смену":"Новая смена"}</h2></div><button type="button" className="close-btn" onClick={()=>setShowShiftForm(false)}><X/></button></div><label>Название смены<input autoFocus required value={shiftTitle} onChange={e=>setShiftTitle(e.target.value)} placeholder="Например, Дневная смена"/></label><label>Место работы<input value={shiftWorkplace} onChange={e=>setShiftWorkplace(e.target.value)} placeholder="Название компании или места"/></label><label>Дата смены<input type="date" required value={shiftDate} onChange={e=>setShiftDate(e.target.value)}/></label><div className="form-grid"><label>Начало<input type="time" required value={shiftStart} onChange={e=>setShiftStart(e.target.value)}/></label><label>Окончание<input type="time" required value={shiftEnd} onChange={e=>setShiftEnd(e.target.value)}/></label></div><label>Перерыв, минут<input type="number" min="0" max="720" step="5" value={shiftBreak} onChange={e=>setShiftBreak(e.target.value)}/></label><label>Оплата<select value={shiftPayType} onChange={e=>setShiftPayType(e.target.value as WorkShift["pay_type"])}><option value="none">Не учитывать оплату</option><option value="hourly">Почасовая ставка</option><option value="per_shift">Оплата за смену</option></select></label>{shiftPayType==="hourly"&&<label>Ставка за час<input type="number" min="0" step="0.01" value={shiftHourlyRate} onChange={e=>setShiftHourlyRate(e.target.value)} placeholder="Например, 350"/></label>}{shiftPayType==="per_shift"&&<label>Оплата за смену<input type="number" min="0" step="0.01" value={shiftRate} onChange={e=>setShiftRate(e.target.value)} placeholder="Например, 2500"/></label>}<label>Заметки<textarea value={shiftNotes} onChange={e=>setShiftNotes(e.target.value)} placeholder="Дополнительная информация"/></label>{!editingShiftId&&<><label>График повторения<select value={shiftPattern} onChange={e=>setShiftPattern(e.target.value as WorkShift["series_pattern"])}><option value="once">Только одна смена</option><option value="2/2">2/2</option><option value="5/2">5/2</option><option value="3/3">3/3</option><option value="custom">Индивидуальный цикл</option></select></label>{shiftPattern!=="once"&&<><label>Создавать график до<input type="date" min={shiftDate} max={(()=>{const d=new Date(shiftDate+"T12:00:00");d.setDate(d.getDate()+365);return toDateKey(d)})()} value={shiftUntil} onChange={e=>setShiftUntil(e.target.value)}/></label>{shiftPattern==="custom"&&<div className="form-grid"><label>Рабочих дней подряд<input type="number" min="1" max="14" value={shiftCustomWork} onChange={e=>setShiftCustomWork(e.target.value)}/></label><label>Выходных дней подряд<input type="number" min="1" max="14" value={shiftCustomRest} onChange={e=>setShiftCustomRest(e.target.value)}/></label></div>}<p className="board-modal-note">Первая дата — первый рабочий день. Далее график повторяется до выбранной даты (не более года).</p></>}</>}<p className="board-modal-note">Если окончание раньше начала, смена автоматически считается ночной и заканчивается на следующий день. При пересечении с задачами или другими сменами приложение предупредит тебя.</p><button className="primary-btn submit-btn" type="submit" disabled={shiftSaving}><Clock3 size={17}/>{shiftSaving?"Сохраняем…":editingShiftId?"Сохранить изменения":shiftPattern==="once"?"Сохранить смену":"Создать график"}</button></form></div>}{showBoardForm&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowBoardForm(false)}}><form className="modal" onSubmit={createBoard}><div className="modal-head"><div><div className="eyebrow">НОВОЕ ПРОСТРАНСТВО</div><h2>Создать доску</h2></div><button type="button" className="close-btn" onClick={()=>setShowBoardForm(false)}><X/></button></div><label>Название доски<input autoFocus required value={boardTitle} onChange={e=>setBoardTitle(e.target.value)} placeholder="Например, Мой проект"/></label><label>Описание<input value={boardDescription} onChange={e=>setBoardDescription(e.target.value)} placeholder="Для чего эта доска?"/></label><p className="board-modal-note">Добавим три стартовые колонки: «Идеи», «В работе» и «Готово». Их можно будет дополнять.</p><button className="primary-btn submit-btn" type="submit" disabled={boardBusy}><Plus size={18}/> Создать доску</button></form></div>}
    {showInviteForm&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget){setShowInviteForm(false);setInviteShareLink("");}}}><form className="modal" onSubmit={inviteBoardMember}><div className="modal-head"><div><div className="eyebrow">СОВМЕСТНАЯ РАБОТА</div><h2>{inviteShareLink?"Приглашение готово":"Пригласить участника"}</h2></div><button type="button" className="close-btn" onClick={()=>{setShowInviteForm(false);setInviteShareLink("");}}><X/></button></div>{inviteShareLink ? <><p className="board-modal-note">Скопируй ссылку и отправь её участнику. Она действует 7 дней, используется один раз и откроет доску только после входа с указанным email.</p><label>Персональная ссылка<input id="invite-share-link" readOnly value={inviteShareLink} onClick={e=>e.currentTarget.select()} onFocus={e=>e.currentTarget.select()}/></label><button type="button" className="primary-btn submit-btn" onClick={async()=>{try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(inviteShareLink);}else{throw new Error("Clipboard API недоступен");}setAuthMessage("Ссылка приглашения скопирована.");}catch{const input=document.getElementById("invite-share-link") as HTMLInputElement | null;if(input){input.focus();input.select();input.setSelectionRange(0,input.value.length);try{const copied=document.execCommand("copy");setAuthMessage(copied?"Ссылка приглашения скопирована.":"Выдели ссылку и скопируй её сочетанием Ctrl+C.");}catch{setAuthMessage("Выдели ссылку и скопируй её сочетанием Ctrl+C.");}}else{setAuthMessage("Не удалось выделить ссылку. Попробуй скопировать её вручную.");}}}}><Link2 size={17}/> Скопировать ссылку</button></> : <><label>Email участника<input autoFocus required type="email" value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)} placeholder="name@example.com"/></label><p className="board-modal-note">Приглашение будет привязано к этому email. Участник должен открыть ссылку и войти в Мой Планнер именно с указанным адресом Google или почты.</p><button className="primary-btn submit-btn" type="submit" disabled={inviteBusy || !inviteEmail.trim()}><Mail size={17}/>{inviteBusy?"Создаём ссылку…":"Создать приглашение"}</button></>}</form></div>}{showCardForm&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowCardForm(false)}}><form className="modal" onSubmit={saveBoardCard}><div className="modal-head"><div><div className="eyebrow">КАРТОЧКА ДОСКИ</div><h2>{editingCardId?"Изменить карточку":"Новая карточка"}</h2></div><button type="button" className="close-btn" onClick={()=>setShowCardForm(false)}><X/></button></div><label>Название<input autoFocus required value={cardTitle} onChange={e=>setCardTitle(e.target.value)} placeholder="Что нужно сделать?"/></label><label>Описание<textarea value={cardDescription} onChange={e=>setCardDescription(e.target.value)} placeholder="Подробности, заметки, ссылки…" rows={3}/></label><div className="form-grid"><label>Срок выполнения<input type="date" value={cardDueDate} onChange={e=>setCardDueDate(e.target.value)}/></label><label>Время<input type="time" value={cardDueTime} onChange={e=>setCardDueTime(e.target.value)} disabled={!cardDueDate}/></label></div><label>Ответственный<select value={cardAssigneeId} onChange={e=>setCardAssigneeId(e.target.value)}><option value="">Не назначен</option><option value={activeBoard?.ownerId || ""}>Владелец доски</option>{boardMembers.filter(m=>m.status==="active"&&m.user_id).map(member=><option key={member.id} value={member.user_id!}>{member.email}</option>)}</select></label><label>Связать с задачей планнера<select value={cardTaskId} onChange={e=>setCardTaskId(e.target.value)}><option value="">Без привязки</option>{tasks.map(task=><option key={task.id} value={task.id}>{task.title} · {new Date(task.date+"T00:00:00").toLocaleDateString("ru-RU",{day:"numeric",month:"short"})}</option>)}</select></label><p className="board-modal-note">Срок карточки и срок связанной задачи хранятся отдельно. Личные задачи других участников не открываются.</p><div className="board-modal-actions">{editingCardId&&<button type="button" className="board-card-delete" onClick={deleteBoardCard}>Удалить карточку</button>}<button className="primary-btn submit-btn" type="submit" disabled={boardBusy}><Pencil size={17}/> Сохранить карточку</button></div></form></div>}
    {editingTaskId&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setEditingTaskId("");}}><form className="modal" onSubmit={saveTaskChanges}><div className="modal-head"><div><div className="eyebrow">МОЯ ЗАДАЧА</div><h2>Редактирование</h2></div><button type="button" className="close-btn" onClick={()=>setEditingTaskId("")}><X/></button></div><label>Название задачи<input autoFocus required value={editTaskTitle} onChange={e=>setEditTaskTitle(e.target.value)} placeholder="Название задачи"/></label><label>Описание<textarea value={editTaskDescription} onChange={e=>setEditTaskDescription(e.target.value)} placeholder="Дополнительные детали, заметки или подготовка к задаче"/></label><div className="form-grid"><label>Дата<input type="date" required value={editTaskDate} onChange={e=>setEditTaskDate(e.target.value)}/></label><label>Время<input type="time" required value={editTaskTime} onChange={e=>setEditTaskTime(e.target.value)}/></label></div><button type="button" className="schedule-suggest-btn" onClick={()=>applyFreeTimeSuggestion("edit")}><Sparkles size={15}/> Подобрать свободное время</button>{scheduleHint&&<p className="schedule-hint">{scheduleHint}</p>}<section className="task-subtasks"><div className="subtasks-heading"><div><b>Подзадачи</b><span>{subtasks.filter(s=>s.task_id===editingTaskId&&s.done).length} из {subtasks.filter(s=>s.task_id===editingTaskId).length} выполнено</span></div></div><div className="subtask-list">{subtasks.filter(s=>s.task_id===editingTaskId).sort((a,b)=>a.position-b.position).map(s=><div className={"subtask-item"+(s.done?" is-done":"")} key={s.id}><button type="button" className="subtask-check" disabled={subtaskBusyId===s.id} onClick={()=>toggleSubtask(s)} aria-label={s.done?"Вернуть подзадачу":"Отметить подзадачу выполненной"}>{s.done?<CheckCircle2 size={18}/>:<Circle size={18}/>}</button><span>{s.title}</span><button type="button" className="subtask-remove" disabled={subtaskBusyId===s.id} onClick={()=>removeSubtask(s.id)} aria-label="Удалить подзадачу"><Trash2 size={15}/></button></div>)}</div><div className="subtask-add-row"><input value={newSubtaskTitle} onChange={e=>setNewSubtaskTitle(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addSubtask();}}} placeholder="Добавить подзадачу…"/><button type="button" className="subtask-add-btn" disabled={!newSubtaskTitle.trim()||subtaskSaving} onClick={addSubtask}>{subtaskSaving?"…":<Plus size={17}/>}</button></div></section><div className="form-grid"><label>Продолжительность<select required value={editTaskDuration} onChange={e=>setEditTaskDuration(e.target.value)}>{[15,30,45,60,90,120,180,240,360,480,600,720,1440].map(minutes=><option key={minutes} value={minutes}>{formatDuration(minutes)}</option>)}</select></label><label>Категория<select value={editTaskCategory} onChange={e=>setEditTaskCategory(e.target.value)}>{["Личное","Работа","Обучение","Семья","Здоровье","Другое"].map(x=><option key={x}>{x}</option>)}</select></label><label>Приоритет<select value={editTaskPriority} onChange={e=>setEditTaskPriority(e.target.value as Task["priority"])}>{["Низкий","Средний","Высокий"].map(x=><option key={x}>{x}</option>)}</select></label></div><section className="task-repeat-settings"><b>Повторение задачи</b><label>Как часто повторять<select value={editRepeatType} onChange={e=>setEditRepeatType(e.target.value as Task["repeat_type"])}><option value="none">Не повторять</option><option value="daily">Каждый день</option><option value="weekly">Каждую неделю</option><option value="monthly">Каждый месяц</option></select></label>{editRepeatType!=="none"&&<><label>Интервал<input type="number" min="1" max="365" value={editRepeatInterval} onChange={e=>setEditRepeatInterval(e.target.value)}/></label><p className="board-modal-note">Например, 2 — каждые {editRepeatType==="daily"?"2 дня":editRepeatType==="weekly"?"2 недели":"2 месяца"}. Следующая задача появится после выполнения текущей.</p><label>Повторять до (необязательно)<input type="date" min={editTaskDate} value={editRepeatUntil} onChange={e=>setEditRepeatUntil(e.target.value)}/></label></>}</section><div className="board-modal-actions"><button type="button" className="board-card-delete" onClick={async()=>{const id=editingTaskId;setEditingTaskId("");await remove(id);}}>Удалить задачу</button><button className="primary-btn submit-btn" type="submit" disabled={editTaskSaving}><Pencil size={17}/>{editTaskSaving?"Сохраняем…":"Сохранить изменения"}</button></div></form></div>}
    {showForm&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><form className="modal" onSubmit={addTask}><div className="modal-head"><div><div className="eyebrow">НОВОЕ ДЕЛО</div><h2>Добавить задачу</h2></div><button type="button" className="close-btn" onClick={()=>setShowForm(false)}><X/></button></div><label>Название задачи<input autoFocus required value={title} onChange={e=>setTitle(e.target.value)} placeholder="Например, прочитать 20 страниц"/></label><label>Описание<textarea value={description} onChange={e=>setDescription(e.target.value)} placeholder="Что важно учесть или подготовить?"/></label><div className="form-grid"><label>Дата<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><label>Время<input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label></div><button type="button" className="schedule-suggest-btn" onClick={()=>applyFreeTimeSuggestion("new")}><Sparkles size={15}/> Подобрать свободное время</button>{scheduleHint&&<p className="schedule-hint">{scheduleHint}</p>}<div className="form-grid"><label>Продолжительность<select required value={durationMinutes} onChange={e=>setDurationMinutes(e.target.value)}><option value="">Выбери время</option>{[15,30,45,60,90,120,180,240,360,480].map(minutes=><option key={minutes} value={minutes}>{formatDuration(minutes)}</option>)}</select></label><label>Категория<select value={category} onChange={e=>setCategory(e.target.value)}>{["Личное","Работа","Обучение","Семья","Здоровье","Другое"].map(x=><option key={x}>{x}</option>)}</select></label><label>Приоритет<select value={priority} onChange={e=>setPriority(e.target.value as Task["priority"])}>{["Низкий","Средний","Высокий"].map(x=><option key={x}>{x}</option>)}</select></label></div><section className="task-repeat-settings"><b>Повторение задачи</b><label>Как часто повторять<select value={repeatType} onChange={e=>setRepeatType(e.target.value as Task["repeat_type"])}><option value="none">Не повторять</option><option value="daily">Каждый день</option><option value="weekly">Каждую неделю</option><option value="monthly">Каждый месяц</option></select></label>{repeatType!=="none"&&<><label>Интервал<input type="number" min="1" max="365" value={repeatInterval} onChange={e=>setRepeatInterval(e.target.value)}/></label><p className="board-modal-note">Следующая задача появится автоматически после выполнения текущей.</p><label>Повторять до (необязательно)<input type="date" min={date} value={repeatUntil} onChange={e=>setRepeatUntil(e.target.value)}/></label></>}</section><button className="primary-btn submit-btn" type="submit"><Plus size={18}/> Сохранить задачу</button></form></div>}
  </div>;
}
