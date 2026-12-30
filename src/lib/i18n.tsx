"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type Lang = "uk" | "en";

const dict = {
  tagline: ["Черга на пралку без походів у підвал", "The laundry queue, without the walk downstairs"],
  intro: [
    "Скануєш QR на дверях пральні, бачиш вільні машини, займаєш свою або стаєш наступним. Без застосунку й реєстрації.",
    "Scan the QR code on the laundry door, see which machines are free, take one or line up. No app and no sign-up.",
  ],
  tryDemo: ["Спробувати демо", "Try the demo"],
  createDorm: ["Підключити свій гуртожиток", "Set up your dorm"],
  haveCode: ["Код пральні з постера", "Laundry code from the poster"],
  open: ["Відкрити", "Open"],
  yourLaundry: ["Твоя пральня", "Your laundry"],
  step1t: ["Скануєш", "Scan"],
  step1: ["QR веде на сторінку саме цієї пральні.", "The QR code opens the page of that laundry room."],
  step2t: ["Займаєш", "Take a machine"],
  step2: ["Обираєш програму й кімнату. Усі бачать таймер.", "Pick a programme and your room. Everyone sees the timer."],
  step3t: ["Забираєш", "Pick up"],
  step3: ["Телефон нагадає. Наступний у черзі дізнається сам.", "Your phone reminds you. The next person hears about it too."],
  privacy: [
    "Зберігаємо лише номер кімнати й анонімний код браузера.",
    "We store only a room number and an anonymous browser code.",
  ],

  demoBanner: ["Демо. Мешканці вигадані, дані скидаються щогодини.", "Demo. The residents are made up and the data resets every hour."],
  secondPhone: ["Відкрити як другий телефон", "Open as a second phone"],
  phone2: ["Це другий телефон", "This is the second phone"],
  demoAdmin: ["Сторінка старости", "Admin page"],

  tabLaundry: ["Пральня", "Laundry"],
  tabThings: ["Речі", "Things"],
  washers: ["Пралки", "Washers"],
  dryers: ["Сушарки", "Dryers"],
  washer: ["Пралка {n}", "Washer {n}"],
  dryer: ["Сушарка {n}", "Dryer {n}"],
  free: ["Вільна", "Free"],
  heldFor: ["Вільна, тримаємо для черги", "Free, held for the queue"],
  heldForYou: ["Вільна, тримаємо для тебе", "Free, held for you"],
  busyUntil: ["Зайнята до {t}", "Busy until {t}"],
  waiting: ["Чекає, щоб забрали: {m} хв", "Waiting for pick-up: {m} min"],
  broken: ["Зламана", "Broken"],
  room: ["кімн. {r}", "room {r}"],
  you: ["це ти", "you"],
  mayMoveNow: ["Можна акуратно переставити речі", "You may carefully move the laundry"],
  mayMoveAt: ["Переставити можна буде о {t}", "May be moved at {t}"],
  minLeft: ["хв", "min"],
  summaryFree: ["Вільних машин: {n}", "Free machines: {n}"],
  summaryNext: ["Усе зайнято. Найближча звільниться о {t}", "All taken. The next one ends at {t}"],
  summaryNone: ["Зараз вільних машин немає", "No free machines right now"],

  take: ["Займаю", "Take it"],
  release: ["Звільнив", "It is free now"],
  collected: ["Забрав речі", "Picked up"],
  move: ["Переставив речі", "I moved it"],
  joinQueue: ["Я наступний", "I am next"],
  leaveQueue: ["Вийти з черги", "Leave the queue"],
  queueEmpty: ["Черги немає", "Nobody is waiting"],
  queue: ["Черга", "Queue"],
  queueNow: ["зараз", "now"],

  doneTitle: ["Готово, забери речі", "Done, pick up your laundry"],
  doneBody: ["{m} закінчила о {t}.", "{m} finished at {t}."],
  calledTitle: ["Твоя черга", "It is your turn"],
  calledBody: ["Є вільна машина. Тримаємо її для тебе до {t}.", "A machine is free. We hold it for you until {t}."],
  movedTitle: ["Твої речі переставили", "Your laundry was moved"],
  movedBody: ["{m} була потрібна наступному. Речі мають бути поруч.", "{m} was needed by the next person. Your things should be next to it."],
  ok: ["Зрозуміло", "Got it"],

  startTitle: ["Займаю: {m}", "Take {m}"],
  programme: ["Програма", "Programme"],
  minutes: ["{n} хв", "{n} min"],
  own: ["Інша", "Other"],
  ownLabel: ["Тривалість, хв (1–240)", "Length in minutes (1–240)"],
  yourRoom: ["Номер кімнати", "Room number"],
  roomHint: ["Його побачать усі, хто відкриє сторінку пральні.", "Everyone who opens this laundry page will see it."],
  startBtn: ["Запустити таймер", "Start the timer"],
  joinTitle: ["Стати в чергу", "Join the queue"],
  cancel: ["Скасувати", "Cancel"],

  pushOn: ["Увімкнути сповіщення", "Turn on notifications"],
  pushWhy: ["Нагадаємо, коли прання закінчиться або підійде черга.", "We will tell you when your wash is done or your turn comes."],
  pushActive: ["Сповіщення увімкнено", "Notifications are on"],
  pushDenied: ["Сповіщення заблоковані в браузері. Нагадаємо на цій сторінці, не закривай її.", "Notifications are blocked in the browser. Keep this page open and we will remind you here."],
  pushNone: ["Цей браузер не вміє сповіщень. Нагадаємо на цій сторінці, не закривай її. На iPhone додай сайт на початковий екран.", "This browser has no notifications. Keep this page open and we will remind you here. On an iPhone, add the site to the home screen."],

  thingsTitle: ["Дошка речей", "Things board"],
  thingsIntro: ["Позич або знайди праску, сушарку, подовжувач. Домовляйтеся особисто: пиши, у якій ти кімнаті.", "Lend or find an iron, a drying rack, an extension cord. Arrange it in person: just leave your room number."],
  offers: ["Можуть позичити", "Can lend"],
  requests: ["Шукають", "Looking for"],
  offer: ["Можу позичити", "I can lend"],
  request: ["Шукаю", "I need"],
  whatThing: ["Яка річ", "What is it"],
  whatPh: ["Праска", "Iron"],
  publish: ["Додати на дошку", "Add to the board"],
  close: ["Прибрати", "Remove"],
  noOffers: ["Поки ніхто нічого не пропонує. Є праска? Додай її.", "Nothing here yet. Do you have an iron? Add it."],
  noRequests: ["Ніхто нічого не шукає.", "Nobody is looking for anything."],

  newTitle: ["Підключити гуртожиток", "Set up a dorm"],
  newIntro: ["Для старости або коменданта. Отримаєш постер із QR і секретне посилання для керування.", "For a floor representative or a warden. You get a QR poster and a secret admin link."],
  dormName: ["Назва гуртожитку", "Dorm name"],
  dormPh: ["Гуртожиток № 1", "Dorm 1"],
  laundryName: ["Назва пральні", "Laundry room name"],
  laundryPh: ["Пральня, 2 поверх", "Laundry, 2nd floor"],
  nWashers: ["Скільки пралок", "Washers"],
  nDryers: ["Скільки сушарок", "Dryers"],
  create: ["Створити", "Create"],

  adminTitle: ["Керування", "Admin"],
  saveLink: ["Збережи це посилання. Воно єдиний ключ до керування, відновити його не можна.", "Save this link. It is the only key to this page and it cannot be recovered."],
  copy: ["Копіювати посилання", "Copy the link"],
  copied: ["Скопійовано", "Copied"],
  poster: ["Постер A4 (PDF)", "A4 poster (PDF)"],
  openPage: ["Сторінка пральні", "Laundry page"],
  machines: ["Машини", "Machines"],
  markBroken: ["Зламалась", "Mark broken"],
  markFixed: ["Полагодили", "Mark repaired"],
  freeUp: ["Звільнити", "Free it"],
  remove: ["Прибрати", "Remove"],
  removeSure: ["Точно прибрати?", "Really remove?"],
  addWasher: ["Додати пралку", "Add a washer"],
  addDryer: ["Додати сушарку", "Add a dryer"],
  rule: ["Коли можна переставити чужі речі", "When may forgotten laundry be moved"],
  ruleNever: ["Ніколи", "Never"],
  ruleAfter: ["Через {n} хв після закінчення", "{n} min after the end"],
  stats: ["Останні 7 днів", "Last 7 days"],
  statStarts: ["прань", "loads"],
  statIdle: ["хв лежать речі після прання (медіана)", "min laundry sits after the end (median)"],
  statMoved: ["разів речі переставили", "times laundry was moved"],
  statPeak: ["Найчастіше перуть о {h}:00–{h2}:00", "The busiest hour is {h}:00–{h2}:00"],
  statEmpty: ["Ще немає даних. Статистика з'явиться після перших прань.", "No data yet. It will appear after the first loads."],
  statDemo: ["Вигадані дані для демо", "Made-up data for the demo"],
  heatLabel: ["Запуски за днями тижня й годинами", "Loads started by weekday and hour"],
  addLaundry: ["Додати ще одну пральню", "Add another laundry room"],
  add: ["Додати", "Add"],

  loading: ["Завантажуємо…", "Loading…"],
  offline: ["Немає зв'язку. Показуємо останні відомі дані.", "No connection. Showing the last known state."],
  notFoundTitle: ["Такої пральні немає", "No such laundry"],
  notFoundBody: ["Перевір код на постері або попроси старосту надрукувати новий.", "Check the code on the poster or ask your representative for a new one."],
  home: ["На головну", "Home page"],
  forbiddenTitle: ["Посилання не підходить", "This link does not work"],
  forbiddenBody: ["Відкрий повне секретне посилання, яке ти зберіг під час створення.", "Open the full secret link you saved when you created the dorm."],

  e_not_found: ["Цього вже немає. Онови сторінку.", "This is gone. Reload the page."],
  e_not_yours: ["Це може зробити лише той, хто займав.", "Only the person who took it can do that."],
  e_not_free: ["Хтось встиг раніше: машина вже зайнята.", "Someone was faster: this machine is taken."],
  e_not_done: ["Прання ще триває.", "The machine is still running."],
  e_not_overdue: ["Ще зарано переставляти речі.", "It is too early to move the laundry."],
  e_not_next: ["Переставити може лише перший у черзі.", "Only the first person in line may move it."],
  e_reserved: ["Машину тримаємо для людини з черги. Стань наступним.", "This machine is held for someone in line. Join the queue."],
  e_already_queued: ["Ти вже в черзі.", "You are already in line."],
  e_machine_available: ["Є вільна машина, черга не потрібна.", "A machine is free, no need to line up."],
  e_bad_duration: ["Вкажи від 1 до 240 хвилин.", "Enter 1 to 240 minutes."],
  e_bad_input: ["Перевір поля: щось заповнено неправильно.", "Check the fields: something is not filled in correctly."],
  e_too_many: ["Забагато дій поспіль. Зачекай хвилину.", "Too many actions in a row. Wait a minute."],
  e_conflict: ["Забагато людей одночасно. Спробуй ще раз.", "Too many people at once. Try again."],
  e_forbidden: ["Немає доступу.", "No access."],
  e_server: ["Не вдалося. Спробуй ще раз.", "That did not work. Try again."],
  e_offline: ["Немає зв'язку. Спробуй ще раз.", "No connection. Try again."],
} satisfies Record<string, [string, string]>;

export type Key = keyof typeof dict;
export type T = (key: Key, vars?: Record<string, string | number>) => string;

export function translate(lang: Lang, key: Key, vars: Record<string, string | number> = {}): string {
  return dict[key][lang === "uk" ? 0 : 1].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
}

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void } | null>(null);

export function LangProvider({ initial, children }: { initial: Lang; children: React.ReactNode }) {
  const [lang, set] = useState(initial);
  const setLang = useCallback((l: Lang) => {
    set(l);
    document.cookie = `lang=${l}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = l;
  }, []);
  // ?lang=en gives the jury a link that opens in English.
  useEffect(() => {
    const wanted = new URLSearchParams(location.search).get("lang");
    if (wanted === "en" || wanted === "uk") setLang(wanted);
  }, [setLang]);
  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLang() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("LangProvider is missing");
  const { lang, setLang } = ctx;
  const t = useCallback<T>((key, vars) => translate(lang, key, vars), [lang]);
  return { lang, setLang, t };
}
