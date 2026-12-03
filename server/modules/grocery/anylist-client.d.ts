/** The least of the unofficial AnyList client (npm `anylist`) the meal plan mirror reads. */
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

  export default class AnyList {
    constructor(options: { email: string; password: string; credentialsFile?: string });
    login(connectWebSocket?: boolean): Promise<void>;
    getMealPlanningCalendarEvents(refreshCache?: boolean): Promise<MealPlanningCalendarEvent[]>;
  }
}
