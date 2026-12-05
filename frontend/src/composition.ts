/**
 * Composition root: the only module that knows concrete classes.
 * Everything else depends on interfaces (ports) and receives collaborators via constructors.
 */
import { ChangeNotifier } from "./application/ChangeNotifier";
import { type BrowserPush, type Clock, type NutritionGateway, type PersistentDocumentStore, type PushGateway, type SpaceGateway, type SyncGateway, systemClock } from "./application/ports";
import { CookService, FavouriteService, IngredientService, NotificationService, NutritionService, PlanService, SpaceService, PreferencesService, RecipeService, ShoppingService, UserRecipeService, VariantService } from "./application/services";
import { ActivityService } from "./application/ActivityService";
import { ProposalService } from "./application/ProposalService";
import { ChangeDescriber } from "./application/ChangeDescriber";
import { BackupService, SyncService } from "./application/SyncService";
import { Catalog } from "./domain/Catalog";
import { CookingMethodRegistry } from "./domain/cooking/CookingMethodRegistry";
import { SensitivityTagger } from "./domain/Sensitivity";
import { DietaryAdvisor } from "./domain/DietaryAdvisor";
import { GlossaryLinker } from "./domain/GlossaryLinker";
import { KcalEstimator } from "./domain/KcalEstimator";
import { RecipeTextParser } from "./domain/RecipeTextParser";
import { UserRecipeBuilder } from "./domain/UserRecipeBuilder";
import { RecipeQuery } from "./domain/RecipeQuery";
import { RecipeResolver } from "./domain/RecipeResolver";
import { ShelfNameResolver } from "./domain/ShelfNameResolver";
import { ShoppingListBuilder } from "./domain/ShoppingListBuilder";
import { StepRenderer } from "./domain/StepRenderer";
import type { SeedBundle } from "./domain/SeedTypes";
import { HttpPushGateway } from "./infrastructure/http/HttpPushGateway";
import { BrowserPushClient } from "./infrastructure/browser/BrowserPush";
import { HttpSpaceGateway } from "./infrastructure/http/HttpSpaceGateway";
import { HttpNutritionGateway } from "./infrastructure/http/HttpNutritionGateway";
import { HttpSyncGateway } from "./infrastructure/http/HttpSyncGateway";
import { DocumentCache } from "./infrastructure/storage/DocumentCache";
import { DocumentCookStore, DocumentLocalSlots, DocumentItemStore, DocumentPlanStore, DocumentPreferencesStore, DocumentSyncSettingsStore, DocumentUserRecipeStore, DocumentVariantRepository } from "./infrastructure/storage/DocumentRepositories";

export interface AppServices {
  catalog: Catalog;
  notifier: ChangeNotifier;
  recipes: RecipeService;
  variants: VariantService;
  plan: PlanService;
  shopping: ShoppingService;
  prefs: PreferencesService;
  sync: SyncService;
  backup: BackupService;
  glossary: GlossaryLinker;
  userRecipes: UserRecipeService;
  nutrition: NutritionService;
  space: SpaceService;
  notifications: NotificationService;
  ingredients: IngredientService;
  activity: ActivityService;
  cook: CookService;
  proposals: ProposalService;
  favourites: FavouriteService;
  sensitivity: SensitivityTagger;
}

export interface CompositionOptions {
  seed: SeedBundle;
  store: PersistentDocumentStore;
  gateway?: SyncGateway;
  nutritionGateway?: NutritionGateway;
  spaceGateway?: SpaceGateway;
  browserPush?: BrowserPush;
  pushGateway?: PushGateway;
  clock?: Clock;
  methods?: CookingMethodRegistry;
}

export async function compose(o: CompositionOptions): Promise<AppServices> {
  const clock = o.clock ?? systemClock;
  const notifier = new ChangeNotifier();
  const cache = await DocumentCache.open(o.store, clock);
  const userRecipeStore = new DocumentUserRecipeStore(cache);
  const itemStore = new DocumentItemStore(cache);
  const catalog = new Catalog(o.seed, userRecipeStore, itemStore);

  const variantRepo = new DocumentVariantRepository(cache);
  const planStore = new DocumentPlanStore(cache);
  const prefsStore = new DocumentPreferencesStore(cache);

  const plan = new PlanService(planStore, notifier, clock);
  const resolver = new RecipeResolver(catalog);
  const renderer = new StepRenderer(catalog, o.methods ?? CookingMethodRegistry.withDefaults());
  const recipes = new RecipeService(catalog, variantRepo, prefsStore, resolver, renderer, new DietaryAdvisor(catalog), new RecipeQuery(catalog), new KcalEstimator(catalog));

  const activity = new ActivityService(cache, new ChangeDescriber(catalog), new DocumentLocalSlots(cache), notifier, clock);
  const syncSettings = new DocumentSyncSettingsStore(cache);
  const sync = new SyncService(cache, o.gateway ?? new HttpSyncGateway(), syncSettings, notifier, clock, 2000, activity);

  return {
    catalog,
    notifier,
    recipes,
    variants: new VariantService(variantRepo, notifier),
    plan: plan,
    shopping: new ShoppingService(plan, recipes, catalog, new ShoppingListBuilder(catalog, new ShelfNameResolver(catalog))),
    prefs: new PreferencesService(prefsStore, notifier),
    sync,
    backup: new BackupService(cache, notifier, clock),
    glossary: new GlossaryLinker(catalog.glossary),
    userRecipes: new UserRecipeService(userRecipeStore, new UserRecipeBuilder(catalog, new RecipeTextParser()), notifier),
    nutrition: new NutritionService(o.nutritionGateway ?? new HttpNutritionGateway()),
    space: new SpaceService(o.spaceGateway ?? new HttpSpaceGateway(), () => sync.syncNow()),
    notifications: new NotificationService(o.browserPush ?? new BrowserPushClient(), o.pushGateway ?? new HttpPushGateway()),
    activity,
    sensitivity: new SensitivityTagger(catalog),
    favourites: new FavouriteService(new DocumentCookStore(cache, "fav"), catalog, notifier, () => syncSettings.get().email),
    proposals: new ProposalService(new DocumentCookStore(cache, "proposal"), planStore, notifier, clock, () => syncSettings.get().email),
    cook: new CookService(new DocumentLocalSlots(cache), new DocumentCookStore(cache), notifier, clock, () => syncSettings.get().email),
    ingredients: new IngredientService(catalog, itemStore, notifier, variantRepo, userRecipeStore)
  };
}
