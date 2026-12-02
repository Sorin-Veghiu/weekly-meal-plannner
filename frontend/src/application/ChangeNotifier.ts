export type Listener = () => void;

/** Observer: services announce changes, the UI re-renders. */
export class ChangeNotifier {
  private readonly listeners = new Set<Listener>();
  private revision = 0;

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getRevision = (): number => this.revision;

  notify(): void {
    this.revision++;
    this.listeners.forEach((l) => l());
  }
}
