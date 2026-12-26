import { Database } from '../infra/Database';
import { Logger } from '../infra/Logger';
import { BackupService } from '../infra/BackupService';
import { Clock, SystemClock } from '../domain/Clock';
import { QuoteCalculator } from '../domain/QuoteCalculator';
import { SettingsRepository } from '../repositories/SettingsRepository';
import { CustomerRepository } from '../repositories/CustomerRepository';
import { ProductRepository } from '../repositories/ProductRepository';
import { MaterialRepository } from '../repositories/MaterialRepository';
import { ProductionUnitRepository } from '../repositories/ProductionUnitRepository';
import { ProductionUnitService } from '../services/ProductionUnitService';
import { MaterialUnitRepository } from '../repositories/MaterialUnitRepository';
import { MaterialUnitService } from '../services/MaterialUnitService';
import { QuoteRepository } from '../repositories/QuoteRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import { SequenceRepository } from '../repositories/SequenceRepository';
import { TombstoneRepository } from '../repositories/TombstoneRepository';
import { SyncRepository } from '../repositories/SyncRepository';
import { SyncService, type SyncNetwork } from './SyncService';
import { RecordLockService } from './RecordLockService';
import { RecordClaims } from '../services/RecordClaims';
import { SyncSettings } from './SyncSettings';
import { LATEST_SCHEMA_VERSION } from '../infra/migrations';
import { SettingsService } from '../services/SettingsService';
import { CustomerService } from '../services/CustomerService';
import { ProductService } from '../services/ProductService';
import { MaterialService } from '../services/MaterialService';
import { QuoteService } from '../services/QuoteService';
import { InvoiceService } from '../services/InvoiceService';
import { PdfService } from '../services/PdfService';
import { LogoSharing } from '../services/LogoSharing';
import { DashboardService } from '../services/DashboardService';
import { StatusSweepService } from '../services/StatusSweepService';
import { FinanceService } from '../services/FinanceService';
import { FinanceRepository } from '../repositories/FinanceRepository';
import { UpdateService, UpdaterPort } from './UpdateService';
import { WhatsNewService } from './WhatsNewService';
import type { AppPreferences } from './AppPreferences';
import { DiagnosticsService } from '../infra/DiagnosticsService';
import { DiagnosticsRepository } from '../repositories/DiagnosticsRepository';
import { systemFacts } from '../infra/systemFacts';
import { SensitiveTerms } from '../infra/SensitiveTerms';
import { DEFAULT_LIMITS, StorageReport } from '../infra/StorageReport';
import { logosFolderOf } from './dataFolder';

/** Things that come from the running Electron app (version, updater, files next to the database). Passed in so tests can use fakes. */
export interface PlatformServices {
  updater: UpdaterPort;
  preferences: AppPreferences;
  appVersion: string;
  isPackaged: boolean;
  readChangelog: () => string | null;
  /** true if a database already existed before this start */
  isExistingInstall: boolean;
  /** the folder where backups are saved by default, so Diagnostics can show how big it has become (#165) */
  backupsDir?: string;
  /** live sync between PCs (#383): where sync.json lives, this PC's name, and (tests only) a network on this PC itself */
  sync?: { file: string; pcName: string; network?: SyncNetwork; findMs?: number };
}

/**
 * Composition root: the only place that knows how the pieces are wired together.
 * Used by the Electron shell and by the tests, so both run the same object graph.
 */
export class AppContainer {
  readonly repositories: {
    settings: SettingsRepository; customers: CustomerRepository; products: ProductRepository; materials: MaterialRepository;
    quotes: QuoteRepository; invoices: InvoiceRepository; sequences: SequenceRepository; productionUnits: ProductionUnitRepository; materialUnits: MaterialUnitRepository;
    tombstones: TombstoneRepository; sync: SyncRepository;
  };
  readonly settingsService: SettingsService;
  readonly customerService: CustomerService;
  readonly productService: ProductService;
  readonly materialService: MaterialService;
  readonly productionUnitService: ProductionUnitService;
  readonly materialUnitService: MaterialUnitService;
  readonly quoteService: QuoteService;
  readonly invoiceService: InvoiceService;
  readonly pdfService: PdfService;
  readonly dashboardService: DashboardService;
  readonly statusSweepService: StatusSweepService;
  readonly financeService: FinanceService;
  readonly backupService: BackupService;
  readonly updateService?: UpdateService;
  readonly whatsNewService?: WhatsNewService;
  readonly diagnosticsService: DiagnosticsService;
  readonly syncService?: SyncService;
  /** the record edit lock (#546): claims a record while one PC edits it; always there, but only asks other PCs when sync runs */
  readonly recordLockService: RecordLockService;

  /**
   * Builds every repository and service around one database.
   * @param database the open database
   * @param logger where problems are logged (default: nothing is written)
   * @param clock the time source (replaceable in tests)
   * @param platform things that come from the running Electron app (updater, preferences, version); omit in tests that need none
   */
  constructor(readonly database: Database, readonly logger: Logger = new Logger(null), clock: Clock = new SystemClock(), platform?: PlatformServices) {
    const r = this.repositories = {
      settings: new SettingsRepository(database), customers: new CustomerRepository(database), products: new ProductRepository(database),
      materials: new MaterialRepository(database), quotes: new QuoteRepository(database), invoices: new InvoiceRepository(database),
      sequences: new SequenceRepository(database, () => this.syncService?.letter() ?? ''), productionUnits: new ProductionUnitRepository(database), materialUnits: new MaterialUnitRepository(database),
      tombstones: new TombstoneRepository(database), sync: new SyncRepository(database, ids => this.customerService.refreshDocumentsOf(ids)),   // #414
    };
    // Known customer names are masked wherever they appear in log text (#158); the list is re-read every 30 s. Every customer, not the
    // first 500 a screen list shows (#315).
    logger.setTermMasker(new SensitiveTerms(() => r.customers.maskingTerms()).mask);
    const calc = new QuoteCalculator();
    const logos = logosFolderOf(database.path);                    // a logo is only ever read from the app's own logos folder (#320)
    this.settingsService = new SettingsService(r.settings, logos, () => this.syncService?.settingsLocked() ?? false);
    this.customerService = new CustomerService(r.customers, r.quotes, r.invoices, database);
    this.materialService = new MaterialService(r.materials);
    this.productService = new ProductService(r.products, r.materials, database, r.productionUnits);
    this.productionUnitService = new ProductionUnitService(r.productionUnits, database);
    this.materialUnitService = new MaterialUnitService(r.materialUnits, database);
    this.quoteService = new QuoteService(database, r.quotes, r.customers, r.products, r.settings, r.sequences, calc, r.productionUnits, clock);
    this.invoiceService = new InvoiceService(database, r.quotes, r.invoices, r.sequences, r.settings, calc, clock);
    this.pdfService = new PdfService(r.quotes, r.invoices, r.customers, r.settings, logos);
    this.dashboardService = new DashboardService(r.quotes, r.invoices);
    this.statusSweepService = new StatusSweepService(r.quotes, r.invoices, clock);
    this.financeService = new FinanceService(new FinanceRepository(database));
    this.backupService = new BackupService(database, logger, undefined, () => this.syncService?.switchOffForRestore());
    const counts = new DiagnosticsRepository(database);
    const storage = new StorageReport({ databaseFile: database.path, logsDir: logger.folder ?? '', backupsDir: platform?.backupsDir ?? null }, DEFAULT_LIMITS);
    this.diagnosticsService = new DiagnosticsService(logger, () => systemFacts({ version: platform?.appVersion ?? 'dev', isPackaged: platform?.isPackaged ?? false, dbFile: database.path, schemaVersion: database.schemaVersion, tableCounts: () => counts.tableCounts() }), Date.now, () => storage.measure());
    if (platform) {
      this.updateService = new UpdateService(platform.updater, platform.preferences, logger, { currentVersion: platform.appVersion, isPackaged: platform.isPackaged });
      this.whatsNewService = new WhatsNewService(platform.preferences, platform.readChangelog, platform.appVersion, platform.isExistingInstall);
      if (platform.sync) {
        this.syncService = new SyncService({
          repo: r.sync, settings: new SyncSettings(platform.sync.file), logger, backup: file => this.backupService.createBackup(file),
          backupsDir: platform.backupsDir ?? null, pcName: platform.sync.pcName, appVersion: platform.appVersion, schema: LATEST_SCHEMA_VERSION, network: platform.sync.network, findMs: platform.sync.findMs, logos: new LogoSharing(r.settings, logos),
        });
      }
    }
    this.recordLockService = new RecordLockService(r.sync, this.syncService?.claims ?? new RecordClaims(), this.syncService ?? null);
  }

  /**
   * The services the screen may call through the IPC router (the allowlist decides which methods).
   * @returns the services by name, with the update, what's-new and sync services only when a platform was given
   */
  get ipcServices(): Record<string, object> {
    return {
      SettingsService: this.settingsService, CustomerService: this.customerService, ProductService: this.productService,
      MaterialService: this.materialService, ProductionUnitService: this.productionUnitService, MaterialUnitService: this.materialUnitService, QuoteService: this.quoteService, InvoiceService: this.invoiceService,
      DashboardService: this.dashboardService, FinanceService: this.financeService, DiagnosticsService: this.diagnosticsService, RecordLockService: this.recordLockService,
      ...(this.updateService ? { UpdateService: this.updateService } : {}),
      ...(this.whatsNewService ? { WhatsNewService: this.whatsNewService } : {}),
      ...(this.syncService ? { SyncService: this.syncService } : {}),
    };
  }
}
