export const branchState = { open: '○', known: '—', explained: '✓' };
export type BranchState = keyof typeof branchState;
export interface Branch {
  id: string;
  title: string;
  note: string;
  state: BranchState;
  children: Branch[];
  terms?: string[];
  summary?: string;
}
export interface Route {
  version: 1;
  topic: string;
  current?: string;
  lastId?: number;
  branches: Branch[];
}
export type RouteEdit =
  { action: 'mark'; branches: string[]; state: 'open' | 'known' } | { action: 'remove'; branch: string };
export interface RouteItem {
  topic: string;
  title: string;
  modified: number;
}
export type RouteResult =
  { route: Route | null; terms: Record<string, string> } | { reason: string; file?: string };
export interface RouteDetails {
  action: string;
  topic: string;
  label: string;
  route: Route | null;
}

export function flattenBranches(branches: Branch[]): Branch[] {
  return branches.flatMap((branch) => [branch, ...flattenBranches(branch.children)]);
}

export function routeCard(details: unknown) {
  if (
    !details ||
    typeof details !== 'object' ||
    !('topic' in details) ||
    typeof details.topic !== 'string' ||
    !('label' in details) ||
    typeof details.label !== 'string' ||
    !('action' in details) ||
    typeof details.action !== 'string'
  )
    return;
  return { topic: details.topic, label: details.label, action: details.action };
}
