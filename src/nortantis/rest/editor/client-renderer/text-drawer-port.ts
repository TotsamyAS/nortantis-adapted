namespace NortantisClient {
	interface TextDrawBounds { left: number; right: number; top: number; bottom: number; }

	export class TextDrawerPort {
		static draw(context: RasterContext, document: RendererDocument): void {
			const settings = document.settings;
			if (!settings?.drawText) return;
			context.save();
			context.translate(settings.borderPadding, settings.borderPadding);

			// Generated labels are layout-managed. Manual labels stay exactly where the user
			// put them, but still act as blockers so auto labels never draw through them.
			const manual = document.texts.filter(text => !text.generated);
			const generated = document.texts.filter(text => text.generated);
			const occupied: TextDrawBounds[] = [];
			for (const text of manual) {
				const bounds = this.measureTextBounds(context, text, settings);
				if (bounds) occupied.push(bounds);
			}
			// Java TextDrawer also treats city artwork as occupied when placing generated text.
			for (const icon of document.icons) {
				if (icon.type !== 'cities') continue;
				occupied.push({
					left: icon.centerX - icon.width * 0.58,
					right: icon.centerX + icon.width * 0.58,
					top: icon.centerY - icon.height * 0.58,
					bottom: icon.centerY + icon.height * 0.58
				});
			}

			for (const text of generated) {
				const bounds = this.measureTextBounds(context, text, settings);
				if (!bounds) continue;
				const style = settings.textStyles[text.textType] || settings.textStyles.Other_mountains;
				const margin = Math.max(4, (style?.size || 22) * settings.constants.sizeMultiplier * 0.12);
				if (occupied.some(other => this.overlaps(bounds, other, margin))) continue;
				occupied.push(bounds);
				this.drawText(context, text, settings);
			}
			for (const text of manual) this.drawText(context, text, settings);
			context.restore();
		}

		private static overlaps(a: TextDrawBounds, b: TextDrawBounds, margin: number): boolean {
			return !(a.right + margin <= b.left || a.left - margin >= b.right || a.bottom + margin <= b.top || a.top - margin >= b.bottom);
		}

		private static measureTextBounds(context: RasterContext, text: TextModel, settings: RenderSettings): TextDrawBounds | null {
			if (!text.text) return null;
			const style = settings.textStyles[text.textType] || settings.textStyles.Other_mountains;
			if (!style) return null;
			const fontSize = Math.max(1, style.size * settings.constants.sizeMultiplier);
			const family = style.fontFamily || style.fontName || 'serif';
			context.save();
			context.font = `${style.italic ? 'italic ' : ''}${style.weight >= 700 ? 'bold ' : ''}${fontSize}px ${JSON.stringify(family)}`;
			const metrics = context.measureText(text.text);
			context.restore();
			const ascent = metrics.actualBoundingBoxAscent || metrics.fontBoundingBoxAscent || fontSize * 0.82;
			const descent = metrics.actualBoundingBoxDescent || metrics.fontBoundingBoxDescent || fontSize * 0.24;
			const spacing = Number.isFinite(text.spacing) ? Math.abs(text.spacing) * ascent / 20 : 0;
			const width = Math.max(fontSize, metrics.width + Math.max(0, [...text.text].length - 1) * spacing);
			const height = Math.max(fontSize, ascent + descent);
			const strokePad = style.boldBackground ? Math.max(1, fontSize * 0.18) : 0;
			const halfWidth = width / 2 + strokePad;
			const halfHeight = height / 2 + strokePad;
			const angle = Number.isFinite(text.angle) ? text.angle : 0;
			const cos = Math.abs(Math.cos(angle));
			const sin = Math.abs(Math.sin(angle));
			// Generated labels are currently straight; this extra curvature allowance keeps the
			// guard correct if a future generator starts using curved river names.
			const curvaturePad = Math.abs(Number(text.curvature) || 0) * Math.min(width, fontSize * 6) * 0.18;
			const rotatedHalfWidth = halfWidth * cos + (halfHeight + curvaturePad) * sin;
			const rotatedHalfHeight = halfWidth * sin + (halfHeight + curvaturePad) * cos + curvaturePad;
			return {
				left: text.x - rotatedHalfWidth,
				right: text.x + rotatedHalfWidth,
				top: text.y - rotatedHalfHeight,
				bottom: text.y + rotatedHalfHeight
			};
		}

		private static drawText(context: RasterContext, text: TextModel, settings: RenderSettings): void {
			if (!text.text) return;
			const style = settings.textStyles[text.textType] || settings.textStyles.Other_mountains;
			if (!style) return;
			const fontSize = Math.max(1, style.size * settings.constants.sizeMultiplier);
			const family = style.fontFamily || style.fontName || 'serif';
			context.save();
			context.translate(text.x, text.y);
			context.rotate(text.angle || 0);
			context.textAlign = 'center';
			context.textBaseline = 'middle';
			context.font = `${style.italic ? 'italic ' : ''}${style.weight >= 700 ? 'bold ' : ''}${fontSize}px ${JSON.stringify(family)}`;
			const color = text.colorOverride || settings.textColor;
			const background = text.boldBackgroundColorOverride || settings.boldBackgroundColor;
			const ascent = context.measureText('Mg').fontBoundingBoxAscent || fontSize * 0.8;
			const spacing = Number.isFinite(text.spacing) ? text.spacing * ascent / 20 : 0;
			const curvature = Number.isFinite(text.curvature) ? text.curvature : 0;
			if (style.boldBackground) {
				context.strokeStyle = StrokePort.rgbaCss(background);
				context.lineWidth = Math.max(1, fontSize * 0.18);
				context.lineJoin = 'round';
				this.drawString(context, text.text, curvature, spacing, true);
			}
			context.fillStyle = StrokePort.rgbaCss(color);
			this.drawString(context, text.text, curvature, spacing, false);
			context.restore();
		}

		private static drawString(context: RasterContext, value: string, curvature: number, spacing: number, stroke: boolean): void {
			if (Math.abs(curvature) < 1e-6 && Math.abs(spacing) < 1e-6) {
				if (stroke) context.strokeText(value, 0, 0); else context.fillText(value, 0, 0);
				return;
			}
			const chars = [...value];
			const widths = chars.map((char) => context.measureText(char).width + spacing);
			const total = widths.reduce((sum, width) => sum + width, 0) - spacing;
			let cursor = -total / 2;
			for (let index = 0; index < chars.length; index += 1) {
				const width = widths[index];
				const x = cursor + width / 2;
				const angleRange = Math.abs(curvature) * Math.PI;
				const radius = angleRange > 0.001 ? total / (2 * angleRange) : 0;
				const theta = total ? 2 * angleRange * x / total : 0;
				const y = radius * (1 - Math.cos(theta)) * Math.sign(curvature);
				const angle = theta * Math.sign(curvature);
				context.save();
				context.translate(radius ? radius * Math.sin(theta) : x, y);
				context.rotate(angle);
				if (stroke) context.strokeText(chars[index], 0, 0); else context.fillText(chars[index], 0, 0);
				context.restore();
				cursor += width;
			}
		}
	}
}
