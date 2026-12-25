export type Step<C> = {
  name: string
  // A reason to skip the step for this context (e.g. no backups for this company).
  skip?(ctx: C): string | false
  done(ctx: C): Promise<boolean>
  run(ctx: C): Promise<void>
}

export type StepStatus = 'done' | 'todo' | 'ran' | 'skipped'
export type StepReport = { name: string; status: StepStatus; note?: string }

export type RunOptions = { dryRun?: boolean; log?: (line: string) => void; afterStep?: () => void }

// Look, then act, then look again: a step that still is not done after run() stops the run.
export async function runSteps<C>(steps: Step<C>[], ctx: C, { dryRun = false, log = console.log, afterStep = () => {} }: RunOptions = {}): Promise<StepReport[]> {
  const reports: StepReport[] = []
  const report = (r: StepReport) => {
    reports.push(r)
    log(`${r.status.padEnd(7)} ${r.name}${r.note ? ` (${r.note})` : ''}`)
  }
  let blocked = false
  for (const step of steps) {
    const reason = step.skip?.(ctx)
    if (reason) {
      report({ name: step.name, status: 'skipped', note: reason })
      continue
    }
    if (dryRun) {
      let done = false
      let note: string | undefined
      try {
        done = await step.done(ctx)
      } catch (error) {
        note = blocked ? 'waits for an earlier step' : (error as Error).message
      }
      if (!done) blocked = true
      report({ name: step.name, status: done ? 'done' : 'todo', note })
      continue
    }
    if (await step.done(ctx)) {
      report({ name: step.name, status: 'done' })
      continue
    }
    await step.run(ctx)
    afterStep()
    if (!(await step.done(ctx))) throw new Error(`${step.name}: still not done after running it`)
    report({ name: step.name, status: 'ran' })
  }
  return reports
}
