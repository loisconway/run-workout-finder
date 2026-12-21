/** A small binary min-heap (keyed, lazy-decrease) for Dijkstra-style searches. */
export class MinHeap {
  private heap: Array<{ key: string; priority: number }> = [];

  get size(): number {
    return this.heap.length;
  }

  push(key: string, priority: number): void {
    this.heap.push({ key, priority });
    let i = this.heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.heap[parent]!.priority <= this.heap[i]!.priority) break;
      [this.heap[parent], this.heap[i]] = [this.heap[i]!, this.heap[parent]!];
      i = parent;
    }
  }

  pop(): { key: string; priority: number } | undefined {
    const top = this.heap[0];
    if (top === undefined) return undefined;
    const last = this.heap.pop()!;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      let i = 0;
      const n = this.heap.length;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && this.heap[l]!.priority < this.heap[smallest]!.priority) smallest = l;
        if (r < n && this.heap[r]!.priority < this.heap[smallest]!.priority) smallest = r;
        if (smallest === i) break;
        [this.heap[smallest], this.heap[i]] = [this.heap[i]!, this.heap[smallest]!];
        i = smallest;
      }
    }
    return top;
  }
}
