/** Hand-stepped damped spring (ported from the prototype). Pure, no DOM. */
export class MoonSpring {
	value: number;
	target: number;
	velocity = 0;

	constructor(
		value: number,
		private readonly stiffness = 0.045,
		private readonly damping = 0.82
	) {
		this.value = value;
		this.target = value;
	}

	/** Advance by `frames` (1 frame = 16.667 ms). */
	step(frames: number): void {
		const iterations = Math.max(1, Math.ceil(frames));
		const h = frames / iterations;
		for (let i = 0; i < iterations; i++) {
			this.velocity += (this.target - this.value) * this.stiffness * h;
			this.velocity *= Math.pow(this.damping, h);
			this.value += this.velocity * h;
		}
	}

	snap(): void {
		this.value = this.target;
		this.velocity = 0;
	}
}
