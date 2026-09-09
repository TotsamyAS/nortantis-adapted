namespace NortantisClient {
	export class JavaRandom {
		private static readonly multiplier = 0x5deece66dn;
		private static readonly addend = 0xbn;
		private static readonly mask = (1n << 48n) - 1n;
		private seed: bigint;
		private haveNextNextGaussian = false;
		private nextNextGaussian = 0;

		constructor(seed: number | bigint | string) {
			const value = typeof seed === 'bigint' ? seed : BigInt(String(seed));
			this.seed = (value ^ JavaRandom.multiplier) & JavaRandom.mask;
		}

		private next(bits: number): number {
			this.seed = (this.seed * JavaRandom.multiplier + JavaRandom.addend) & JavaRandom.mask;
			return Number(this.seed >> BigInt(48 - bits));
		}

		nextBoolean(): boolean {
			return this.next(1) !== 0;
		}

		nextInt(bound?: number): number {
			if (bound == null) {
				const value = this.next(32);
				return value >= 0x80000000 ? value - 0x100000000 : value;
			}
			if (!Number.isInteger(bound) || bound <= 0) throw new Error('bound must be positive');
			if ((bound & -bound) === bound) return Math.floor((bound * this.next(31)) / 0x80000000);
			let bits: number;
			let value: number;
			do {
				bits = this.next(31);
				value = bits % bound;
			} while (bits - value + (bound - 1) >= 0x80000000);
			return value;
		}

		nextLong(): bigint {
			const high = BigInt(this.next(32));
			const low = BigInt(this.next(32));
			const combined = (high << 32n) + low;
			return combined >= (1n << 63n) ? combined - (1n << 64n) : combined;
		}

		nextFloat(): number {
			return this.next(24) / 16777216;
		}

		nextDouble(): number {
			return (this.next(26) * 134217728 + this.next(27)) / 9007199254740992;
		}

		nextDoubleRange(origin: number, bound: number): number {
			if (!(origin < bound)) throw new Error('bound must be greater than origin');
			let result = origin + (bound - origin) * this.nextDouble();
			if (result >= bound) result = bound - Number.EPSILON * Math.max(1, Math.abs(bound));
			return result;
		}

		nextGaussian(): number {
			if (this.haveNextNextGaussian) {
				this.haveNextNextGaussian = false;
				return this.nextNextGaussian;
			}
			let v1 = 0;
			let v2 = 0;
			let s = 0;
			do {
				v1 = 2 * this.nextDouble() - 1;
				v2 = 2 * this.nextDouble() - 1;
				s = v1 * v1 + v2 * v2;
			} while (s >= 1 || s === 0);
			const multiplier = Math.sqrt((-2 * Math.log(s)) / s);
			this.nextNextGaussian = v2 * multiplier;
			this.haveNextNextGaussian = true;
			return v1 * multiplier;
		}
	}
}
