/** The least of the unofficial AnyList client (npm `anylist`) the meal plan mirror and the recipe sheet read. */
declare module 'anylist' {
  export type MealPlanningCalendarEvent = {
    identifier: string;
    date: Date;
    details?: string | null;
    labelId?: string | null;
    orderAddedSortIndex?: number | null;
    recipeId?: string | null;
    title?: string | null;
    recipe?: { name?: string | null } | null;
  };

  export type AnyListRecipe = {
    identifier: string;
    name?: string | null;
    servings?: string | null;
    prepTime?: number | null;
    cookTime?: number | null;
    preparationSteps?: string[] | null;
    ingredients?: { name?: string | null; quantity?: string | null; note?: string | null }[] | null;
  };

  export default class AnyList {
    constructor(options: { email: string; password: string; credentialsFile?: string });
    login(connectWebSocket?: boolean): Promise<void>;
    getMealPlanningCalendarEvents(refreshCache?: boolean): Promise<MealPlanningCalendarEvent[]>;
    getRecipes(refreshCache?: boolean): Promise<AnyListRecipe[]>;
  }
}
