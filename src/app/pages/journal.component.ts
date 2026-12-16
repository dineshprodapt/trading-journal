import { Component, afterNextRender, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MistakesComponent } from './mistakes.component';
import { ReportsComponent } from './reports.component';
import { TradingRulesComponent } from './trading-rules.component';
import { ThemeToggleComponent } from '../shared/theme-toggle.component';
import { AuthService, friendlyError } from '../core/auth.service';
import { JournalService } from '../core/journal.service';
import {
  DailyRow,
  Entry,
  dailyRows,
  summary,
  monthlyRows,
  worstLoss,
  money,
  monthLabel,
  today,
  yesterday,
  toPaise,
} from '../core/journal.model';
import { ExportService } from '../core/export.service';
import { TrendChartComponent } from '../shared/trend-chart.component';
import { ReflectionAnimationComponent } from '../shared/reflection-animation.component';
import { MetricAnimationComponent } from '../shared/metric-animation.component';
@Component({
  selector: 'app-journal',
  imports: [CommonModule, FormsModule, ReactiveFormsModule, TrendChartComponent, ReflectionAnimationComponent, MetricAnimationComponent, RouterLink, MistakesComponent, ReportsComponent, TradingRulesComponent, ThemeToggleComponent],
  templateUrl: './journal.component.html',
  host: {
    '(window:scroll)': 'updateActiveSection()',
    '(window:resize)': 'updateActiveSection()',
  },
})
export class JournalComponent {
  private readonly route = inject(ActivatedRoute);
  readonly isRulesPage = this.route.snapshot.data['tradingRules'] === true;
  readonly isMistakesPage = this.route.snapshot.data['mistakes'] === true;
  readonly isReportsPage = this.route.snapshot.data['reports'] === true;
  readonly isDetailPage = this.isRulesPage || this.isMistakesPage || this.isReportsPage;
  auth = inject(AuthService);
  displayName = computed(() => {
    const user = this.auth.user();
    return (
      user?.providerData
        .find((provider) => provider.providerId === 'google.com')
        ?.displayName?.trim() ||
      user?.displayName?.trim() ||
      (this.auth.demo ? 'Demo Trader' : 'Trader')
    );
  });
  activeSection = signal<'overview' | 'daily' | 'monthly'>('overview');
  quotesPaused = signal(false);
  readonly quotes = [
    'Trust your process',
    'Patience builds progress',
    'Discipline over impulse',
    'Reflect. Refine. Repeat.',
    'Small steps matter',
    'Stay curious',
  ];
  journal = inject(JournalService);
  exporter = inject(ExportService);
  router = inject(Router);
  fb = inject(FormBuilder);
  money = money;
  monthLabel = monthLabel;
  month = signal('');
  summaryYear = signal(today().slice(0, 4));
  search = signal('');
  status = signal('');
  page = signal(1);
  pageSize = signal(10);
  sort = signal<keyof DailyRow>('date');
  descending = signal(true);
  busy = signal(false);
  notice = signal('');
  error = signal('');
  showForm = signal(false);
  editing = signal<Entry | null>(null);
  deleting = signal<Entry | null>(null);
  form = this.fb.group({
    date: [yesterday(), [Validators.required]],
    startingCapital: this.fb.control<number | null>(null, [
      Validators.min(0),
      Validators.max(1e10),
    ]),
    pnl: this.fb.control<number | null>(null, [
      Validators.required,
      Validators.min(-1e10),
      Validators.max(1e10),
    ]),
    notes: ['', [Validators.maxLength(2000)]],
    tradeCount: this.fb.control<number | null>(null, [
      Validators.min(0),
      Validators.max(100000),
      Validators.pattern(/^\d+$/),
    ]),
  });
  all = computed(() => dailyRows(this.journal.entries()));
  months = computed(() =>
    [
      ...new Set([
        // October 2026 through October 2037, inclusive.
        ...Array.from({ length: (2037 - 2026) * 12 + 1 }, (_, i) => {
          const d = new Date(2026, 9 + i, 1);
          return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
        }),
        ...this.all().map((e) => e.month),
      ]),
    ].sort(),
  );
  period = computed(() => this.all().filter((e) => !this.month() || e.month === this.month()));
  metrics = computed(() => summary(this.period()));
  winRateMonth = signal(today().slice(0, 7));
  winRateMonths = computed(() => [...new Set([...this.months(), today().slice(0, 7)])].sort());
  monthlyWinRate = computed(() => monthlyRows(this.all(), [this.winRateMonth()])[0]);
  monthly = computed(() =>
    monthlyRows(this.period(), this.month() ? [this.month()] : this.months()),
  );
  summaryYears = computed(() => [...new Set(this.monthly().map((m) => m.month.slice(0, 4)))]);
  currentSummaryYear = computed(() =>
    this.summaryYears().includes(this.summaryYear()) ? this.summaryYear() : this.summaryYears()[0],
  );
  summaryYearIndex = computed(() => this.summaryYears().indexOf(this.currentSummaryYear()));
  visibleMonths = computed(() =>
    this.monthly().filter((m) => m.month.startsWith(this.currentSummaryYear() + '-')),
  );
  changeSummaryYear(offset: number) {
    const year = this.summaryYears()[this.summaryYearIndex() + offset];
    if (year) this.summaryYear.set(year);
  }
  activeMonths = computed(() => this.monthly().filter((m) => m.days > 0));
  bestMonth = computed(() => [...this.activeMonths()].sort((a, b) => b.pnl - a.pnl)[0]);
  worstMonth = computed(() => worstLoss(this.activeMonths()));
  bestDay = computed(() =>
    this.period().length ? Math.max(...this.period().map((e) => e.pnl)) : null,
  );
  worstDay = computed(() => worstLoss(this.period())?.pnl ?? null);
  filtered = computed(() =>
    this.period().filter(
      (e) =>
        (!this.status() || e.status === this.status()) &&
        (!this.search() ||
          [e.date, e.day, e.month, e.notes, e.status]
            .join(' ')
            .toLowerCase()
            .includes(this.search().toLowerCase())),
    ),
  );
  sorted = computed(() =>
    [...this.filtered()].sort((a, b) => {
      const x = a[this.sort()],
        y = b[this.sort()];
      if (x === null) return y === null ? 0 : 1;
      if (y === null) return -1;
      const result =
        typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return (this.descending() ? -1 : 1) * result;
    }),
  );
  pages = computed(() => Math.max(1, Math.ceil(this.sorted().length / this.pageSize())));
  currentPage = computed(() => Math.min(this.page(), this.pages()));
  visible = computed(() =>
    this.sorted().slice(
      (this.currentPage() - 1) * this.pageSize(),
      this.currentPage() * this.pageSize(),
    ),
  );
  chartRange = signal('latest');
  chartYear = signal(today().slice(0, 4));
  chartYears = computed(() => [...new Set([today().slice(0, 4), ...this.months().map(m => m.slice(0, 4))])].filter(year => year >= '2026').sort().reverse());
  chartMonthlyRows = computed(() => {
    const end = this.chartRange() === 'year' ? this.chartYear() + '-12'
      : '2027-10';
    const [year, month] = end.split('-').map(Number);
    const count = this.chartRange() === 'latest' ? 13 : 12;
    const keys = Array.from({ length: count }, (_, index) => {
      const date = new Date(year, month - count + index, 1);
      return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
    }).filter(key => key >= '2026-10');
    return monthlyRows(this.all(), keys);
  });
  chartMonths = computed(() => this.chartMonthlyRows().map(m => monthLabel(m.month)));
  chartMonthlyValues = computed(() => this.chartMonthlyRows().map(m => m.pnl));
  chartMonthlyPercentages = computed(() => this.chartMonthlyRows().map(m => m.profitPercent));
  chartRangeLabel = computed(() => this.chartMonths()[0] + ' – ' + this.chartMonths().at(-1));
  chartMonthlyTotal = computed(() => this.chartMonthlyRows().some(row => row.days > 0)
    ? this.chartMonthlyValues().reduce((sum, value) => sum + value, 0) : null);
  chartCumulativeTotal = computed(() => this.chartCumulative().at(-1) ?? null);
  chartDates = computed(() => this.period().map((e) => e.date));
  chartCumulative = computed(() => this.period().map((e) => e.cumulative));
  currentStreak = computed(() => {
    const rows = this.period();
    const last = rows.at(-1);
    if (!last) return { kind: 'empty', label: 'No recorded days' };
    if (last.pnl === 0) return { kind: 'flat', label: 'Flat day' };
    const winning = last.pnl > 0;
    let count = 0;
    for (let index = rows.length - 1; index >= 0; index--) {
      if (rows[index].pnl === 0 || (rows[index].pnl > 0) !== winning) break;
      count++;
    }
    return { kind: winning ? 'win' : 'loss', label: `${count} ${winning ? 'winning' : 'losing'} ${count === 1 ? 'day' : 'days'}` };
  });
  constructor() {
    afterNextRender(() => {
      const section = this.route.snapshot.fragment;
      if (!this.isDetailPage && (section === 'overview' || section === 'daily' || section === 'monthly')) {
        this.scrollToSection(section);
      } else {
        this.updateActiveSection();
      }
    });
    effect(() => {
      if (!this.auth.demo && !this.auth.user()) void this.router.navigateByUrl('/login');
    });
  }
  scrollToTop() {
    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  updateActiveSection() {
    if (this.isDetailPage) return;
    const threshold = (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0) + 24;
    let current: 'overview' | 'daily' | 'monthly' = 'overview';
    for (const section of ['daily', 'monthly'] as const) {
      const target = document.getElementById(section);
      if (target && target.getBoundingClientRect().top <= threshold) current = section;
    }
    // The last section can be too short to reach the header at the end of the page.
    if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
      && document.getElementById('monthly')) current = 'monthly';
    this.activeSection.set(current);
  }
  scrollToSection(section: 'overview' | 'daily' | 'monthly') {
    if (this.isDetailPage) {
      void this.router.navigate(['/journal'], { fragment: section });
      return;
    }
    const target = document.getElementById(section);
    if (!target) return;
    const headerHeight = document.querySelector('.topbar')?.getBoundingClientRect().height ?? 0;
    target.style.scrollMarginTop = `${headerHeight + 20}px`;
    this.activeSection.set(section);
    target.focus({ preventScroll: true });
    target.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
      block: 'start',
    });
  }
  changeMonth(value: string) {
    this.month.set(value);
    if (value) this.summaryYear.set(value.slice(0, 4));
    this.page.set(1);
  }
  order(key: keyof DailyRow) {
    if (this.sort() === key) this.descending.update((v) => !v);
    else {
      this.sort.set(key);
      this.descending.set(key === 'date');
    }
    this.page.set(1);
  }
  sortLabel(key: keyof DailyRow) {
    return this.sort() === key ? (this.descending() ? ' ↓' : ' ↑') : '';
  }
  add() {
    this.editing.set(null);
    this.form.reset({
      date: yesterday(),
      startingCapital: null,
      pnl: null,
      notes: '',
      tradeCount: null,
    });
    this.openForm();
  }
  edit(e: Entry) {
    this.editing.set({ ...e });
    this.form.reset({
      date: e.date,
      startingCapital: e.startingCapital === null ? null : e.startingCapital / 100,
      pnl: e.pnl / 100,
      notes: e.notes,
      tradeCount: e.tradeCount,
    });
    this.openForm();
  }
  openForm() {
    this.error.set('');
    this.notice.set('');
    this.showForm.set(true);
    setTimeout(() => document.getElementById('entry-date')?.focus());
  }
  async save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      const v = this.form.getRawValue(),
        previous = this.editing();
      const pnl = toPaise(v.pnl);
      if (pnl === null) throw Error('Enter P&L, including 0 for a flat day.');
      await this.journal.save(
        {
          date: v.date!,
          startingCapital: toPaise(v.startingCapital),
          pnl,
          notes: v.notes || '',
          tradeCount: v.tradeCount,
          revision: (previous?.revision ?? 0) + 1,
        },
        previous?.revision ?? null,
      );
      if (this.month() && this.month() !== v.date!.slice(0, 7)) {
        this.changeMonth(v.date!.slice(0, 7));
      }
      this.search.set('');
      this.status.set('');
      this.sort.set('date');
      this.descending.set(true);
      this.page.set(Math.floor(this.sorted().findIndex(e => e.date === v.date) / this.pageSize()) + 1);
      this.showForm.set(false);
      this.notice.set(
        this.auth.demo ? 'Saved on this browser in demo mode.' : 'Entry saved to Firestore.',
      );
    } catch (e) {
      this.error.set(friendlyError(e));
    } finally {
      this.busy.set(false);
    }
  }
  async confirmDelete() {
    const e = this.deleting();
    if (!e) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.journal.remove(e);
      this.deleting.set(null);
      this.notice.set('Entry deleted.');
    } catch (e) {
      this.error.set(friendlyError(e));
    } finally {
      this.busy.set(false);
    }
  }
  async logout() {
    try {
      await this.auth.logout();
      await this.router.navigateByUrl('/login');
    } catch (e) {
      this.error.set(friendlyError(e));
    }
  }
  samples() {
    try {
      this.journal.loadSamples();
    } catch {
      this.error.set('Browser storage is unavailable.');
    }
  }
  clearDemo() {
    if (confirm('Clear all local demo entries?')) {
      try {
        this.journal.clearDemo();
      } catch {
        this.error.set('Browser storage is unavailable.');
      }
    }
  }
  async exportExcel() {
    this.busy.set(true);
    try {
      await this.exporter.excel(this.all());
    } catch {
      this.error.set('Excel export failed. Try again or use CSV.');
    } finally {
      this.busy.set(false);
    }
  }
  export(all = false) {
    this.exporter.csv(all ? this.all() : this.sorted());
  }
}
