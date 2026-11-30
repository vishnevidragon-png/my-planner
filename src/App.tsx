import { useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, Circle, Clock3, LayoutDashboard, ListTodo, Plus, Search, Sparkles, Target, Trash2, X } from "lucide-react";

type Task = { id: string; title: string; date: string; time: string; category: string; priority: "Низкий" | "Средний" | "Высокий"; done: boolean };
const today = new Date().toISOString().slice(0, 10);
const initial: Task[] = [
  { id: "1", title: "Составить план на неделю", date: today, time: "09:00", category: "Личное", priority: "Высокий", done: true },
  { id: "2", title: "Разобрать рабочие задачи", date: today, time: "11:30", category: "Работа", priority: "Средний", done: false },
  { id: "3", title: "Выделить время на обучение", date: today, time: "18:00", category: "Обучение", priority: "Средний", done: false },
  { id: "4", title: "Прогулка и отдых", date: today, time: "20:00", category: "Личное", priority: "Низкий", done: false }
];
const dateLabel = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long" }).format(new Date());

export default function App() {
  const [tasks, setTasks] = useState<Task[]>(() => {
    try { const saved = localStorage.getItem("my-planner-tasks"); return saved ? JSON.parse(saved) as Task[] : initial; } catch { return initial; }
  });
  const [active, setActive] = useState("Сегодня");
  const [query, setQuery] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("12:00");
  const [category, setCategory] = useState("Личное");
  const [priority, setPriority] = useState<Task["priority"]>("Средний");
  const [filter, setFilter] = useState("Все");

  const save = (next: Task[]) => { setTasks(next); localStorage.setItem("my-planner-tasks", JSON.stringify(next)); };
  const visible = useMemo(() => tasks.filter(t => {
    const matchesTab = active === "Все задачи" || (active === "Сегодня" ? t.date === today : active === "Запланировано" ? t.date > today : true);
    const matchesQuery = t.title.toLowerCase().includes(query.toLowerCase());
    const matchesFilter = filter === "Все" || (filter === "Выполнено" ? t.done : !t.done);
    return matchesTab && matchesQuery && matchesFilter;
  }).sort((a,b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)), [tasks, active, query, filter]);
  const done = tasks.filter(t => t.done).length;
  const todayTasks = tasks.filter(t => t.date === today);
  const progress = todayTasks.length ? Math.round(todayTasks.filter(t => t.done).length / todayTasks.length * 100) : 0;

  function addTask(e: React.FormEvent) {
    e.preventDefault(); if (!title.trim()) return;
    save([...tasks, { id: crypto.randomUUID(), title: title.trim(), date, time, category, priority, done: false }]);
    setTitle(""); setShowForm(false);
  }
  function toggle(id: string) { save(tasks.map(t => t.id === id ? { ...t, done: !t.done } : t)); }
  function remove(id: string) { save(tasks.filter(t => t.id !== id)); }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><Sparkles size={21}/></div><div><b>my planner</b><small>твой личный помощник</small></div></div>
      <div className="nav-caption">МЕНЮ</div>
      {[
        {name:"Сегодня",icon:<LayoutDashboard size={18}/>},
        {name:"Все задачи",icon:<ListTodo size={18}/>},
        {name:"Запланировано",icon:<CalendarDays size={18}/>},
        {name:"Цели",icon:<Target size={18}/>}
      ].map(item=><button key={item.name} className={`nav-item ${active===item.name?"selected":""}`} onClick={()=>setActive(item.name)}>{item.icon}{item.name}{item.name==="Сегодня"&&<span className="nav-count">{todayTasks.length}</span>}</button>)}
      <div className="sidebar-bottom"><div className="mini-card"><div className="mini-icon"><Sparkles size={17}/></div><b>Маленькие шаги — большие результаты</b><p>Планируй в своём ритме и отмечай каждый успех.</p></div><div className="profile"><div className="avatar">Ю</div><div><b>Мой профиль</b><small>Личное пространство</small></div></div></div>
    </aside>
    <main className="main">
      <header className="topbar"><div className="crumb">Моё пространство <span>/</span> <b>{active}</b></div><button className="primary-btn top-add" onClick={()=>setShowForm(true)}><Plus size={18}/> Новая задача</button></header>
      <section className="welcome"><div><div className="eyebrow">ТВОЙ ПЛАН НА ДЕНЬ</div><h1>Привет! Всё начинается<br/>с маленького шага <span>✦</span></h1><p className="date-line">{dateLabel.charAt(0).toUpperCase()+dateLabel.slice(1)} · Сделай сегодня немного для себя</p></div><div className="welcome-art"><div className="sun">☀</div><div className="art-note">У тебя всё<br/>получится!</div><div className="art-star">✦</div></div></section>
      <section className="stats">
        <div className="stat-card lavender"><div className="stat-top"><span>Задач сегодня</span><CalendarDays size={19}/></div><strong>{todayTasks.length}</strong><small>Запланировано на сегодня</small></div>
        <div className="stat-card mint"><div className="stat-top"><span>Выполнено</span><CheckCircle2 size={19}/></div><strong>{done}</strong><small>Всего завершённых задач</small></div>
        <div className="stat-card peach"><div className="stat-top"><span>Прогресс дня</span><Target size={19}/></div><strong>{progress}%</strong><div className="progress-track"><div style={{width:`${progress}%`}}/></div></div>
      </section>
      <section className="tasks-section" key={active}>
        <div className="section-heading"><div><div className="eyebrow">НЕБОЛЬШИЕ ДЕЛА — БОЛЬШОЙ ПРОГРЕСС</div><h2>{active==="Сегодня"?"Задачи на сегодня":active}</h2></div><button className="text-btn" onClick={()=>setActive("Все задачи")}>Все задачи <span>→</span></button></div>
        <div className="toolbar"><div className="search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Найти задачу..."/></div><div className="filters">{["Все","Активные","Выполнено"].map(f=><button key={f} onClick={()=>setFilter(f)} className={filter===f?"filter-active":""}>{f}</button>)}</div></div>
        <div className="task-list">{visible.length===0?<div className="empty"><div>🌱</div><b>Пока здесь пусто</b><span>Добавь задачу — и пусть день станет продуктивнее.</span><button className="primary-btn" onClick={()=>setShowForm(true)}><Plus size={17}/> Добавить задачу</button></div>:visible.map((task,index)=><article style={{animationDelay:`${Math.min(index*70,420)}ms`}} className={`task-row ${task.done?"is-done":""}`} key={task.id}><button className="check-btn" onClick={()=>toggle(task.id)} aria-label={task.done?"Отменить выполнение":"Отметить выполненной"}>{task.done?<CheckCircle2 size={22}/>:<Circle size={22}/>}</button><div className="task-main"><b>{task.title}</b><div className="task-meta"><span><Clock3 size={13}/>{task.time}</span><span className="category">{task.category}</span><span className={`priority p-${task.priority}`}>{task.priority} приоритет</span>{task.date!==today&&<span>{new Date(task.date+"T00:00:00").toLocaleDateString("ru-RU",{day:"numeric",month:"short"})}</span>}</div></div><button className="delete-btn" onClick={()=>remove(task.id)} aria-label="Удалить задачу"><Trash2 size={17}/></button></article>)}</div>
      </section>
      <footer>С любовью к твоему времени <span>✦</span> My Planner</footer>
    </main>
    <nav className="mobile-tabbar" aria-label="Основная навигация">
      {[
        {name:"Сегодня",icon:<LayoutDashboard size={20}/>},
        {name:"Все задачи",icon:<ListTodo size={20}/>},
        {name:"Добавить",icon:<Plus size={22}/>},
        {name:"Запланировано",icon:<CalendarDays size={20}/>},
        {name:"Цели",icon:<Target size={20}/>}
      ].map(item=><button key={item.name} className={`mobile-tab ${active===item.name?"tab-active":""} ${item.name==="Добавить"?"tab-create":""}`} onClick={()=>item.name==="Добавить"?setShowForm(true):setActive(item.name)} aria-label={item.name}>
        <span className="tab-icon">{item.icon}</span><small>{item.name==="Запланировано"?"Планы":item.name==="Все задачи"?"Задачи":item.name==="Добавить"?"":item.name}</small>
      </button>)}
    </nav>
    {showForm&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><form className="modal" onSubmit={addTask}><div className="modal-head"><div><div className="eyebrow">НОВОЕ ДЕЛО</div><h2>Добавить задачу</h2></div><button type="button" className="close-btn" onClick={()=>setShowForm(false)}><X/></button></div><label>Название задачи<input autoFocus required value={title} onChange={e=>setTitle(e.target.value)} placeholder="Например, прочитать 20 страниц"/></label><div className="form-grid"><label>Дата<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><label>Время<input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label></div><div className="form-grid"><label>Категория<select value={category} onChange={e=>setCategory(e.target.value)}>{["Личное","Работа","Обучение","Семья","Здоровье","Другое"].map(x=><option key={x}>{x}</option>)}</select></label><label>Приоритет<select value={priority} onChange={e=>setPriority(e.target.value as Task["priority"])}>{["Низкий","Средний","Высокий"].map(x=><option key={x}>{x}</option>)}</select></label></div><button className="primary-btn submit-btn" type="submit"><Plus size={18}/> Сохранить задачу</button></form></div>}
  </div>;
}