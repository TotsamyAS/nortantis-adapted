namespace NortantisClient {
	export interface JournalEntry {
		sequence: number;
		revision: number | null;
		operation: RendererOperation;
		status: 'pending' | 'acknowledged';
	}

	export class OperationJournal {
		private entries: JournalEntry[] = [];
		private nextSequence = 1;

		clear(): void {
			this.entries = [];
			this.nextSequence = 1;
		}

		record(operation: RendererOperation): JournalEntry {
			const entry: JournalEntry = {
				sequence: this.nextSequence++,
				revision: null,
				operation: structuredClone(operation),
				status: 'pending'
			};
			this.entries.push(entry);
			return entry;
		}

		acknowledge(revision: number, operations: RendererOperation[]): void {
			let operationIndex = 0;
			for (const entry of this.entries) {
				if (entry.status !== 'pending') continue;
				if (operationIndex >= operations.length) break;
				entry.status = 'acknowledged';
				entry.revision = revision;
				operationIndex += 1;
			}
		}

		discard(operations: RendererOperation[]): void {
			let remaining = operations.length;
			for (let index = this.entries.length - 1; index >= 0 && remaining > 0; index -= 1) {
				if (this.entries[index].status !== 'pending') continue;
				this.entries.splice(index, 1);
				remaining -= 1;
			}
		}

		pruneThroughRevision(revision: number): void {
			this.entries = this.entries.filter((entry) => entry.revision == null || entry.revision > revision);
		}

		pendingOperations(): RendererOperation[] {
			return this.entries
				.filter((entry) => entry.status === 'pending')
				.map((entry) => structuredClone(entry.operation));
		}

		snapshot(): JournalEntry[] {
			return this.entries.map((entry) => ({ ...entry, operation: structuredClone(entry.operation) }));
		}
	}
}
