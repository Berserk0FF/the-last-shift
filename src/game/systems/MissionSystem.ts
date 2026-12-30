import type { MissionStep } from '../types.ts';

export class MissionSystem {
  private steps: MissionStep[];
  private currentIndex = 0;

  constructor(initialSteps: MissionStep[]) {
    this.steps = initialSteps.map((s) => ({ ...s, completed: false }));
  }

  public reset(initialSteps: MissionStep[]): void {
    this.steps = initialSteps.map((s) => ({ ...s, completed: false }));
    this.currentIndex = 0;
  }

  public getCurrent(): MissionStep {
    return this.steps[Math.min(this.currentIndex, this.steps.length - 1)];
  }

  public getIndex(): number {
    return this.currentIndex;
  }

  public getCompletedIds(): string[] {
    return this.steps.filter((s) => s.completed).map((s) => s.id);
  }

  public complete(missionId: string): MissionStep | null {
    const step = this.steps.find((s) => s.id === missionId);
    if (!step || step.completed) return null;
    step.completed = true;

    // Advance pointer to first uncompleted step
    const nextIdx = this.steps.findIndex((s) => !s.completed);
    this.currentIndex = nextIdx === -1 ? this.steps.length - 1 : nextIdx;
    return this.getCurrent();
  }

  public load(index: number, completedIds: string[]): void {
    const set = new Set(completedIds);
    for (const step of this.steps) {
      step.completed = set.has(step.id);
    }
    this.currentIndex = Math.max(0, Math.min(index, this.steps.length - 1));
  }

  public isAllComplete(): boolean {
    return this.steps.every((s) => s.completed);
  }
}
