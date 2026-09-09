namespace NortantisClient {
	export class ImageHelperPort {
		static normalizedGray(data: Uint8ClampedArray, offset: number): number {
			return (data[offset] + data[offset + 1] + data[offset + 2]) * data[offset + 3] / (3 * 255 * 255);
		}

		static gray(data: Uint8ClampedArray, offset: number): number {
			return Math.round(this.normalizedGray(data, offset) * 255);
		}

		static maskWithImage(image1: RasterImage, image2: RasterImage, mask: RasterImage): RasterImage {
			const width = Math.min(image1.width, image2.width, mask.width);
			const height = Math.min(image1.height, image2.height, mask.height);
			const first = image1.context.getImageData(0, 0, width, height);
			const second = image2.context.getImageData(0, 0, width, height);
			const maskData = mask.context.getImageData(0, 0, width, height);
			const result = new RasterImage(width, height);
			const output = result.context.createImageData(width, height);
			for (let index = 0; index < output.data.length; index += 4) {
				const level = this.normalizedGray(maskData.data, index);
				const inverse = 1 - level;
				output.data[index] = Math.trunc(level * first.data[index] + inverse * second.data[index]);
				output.data[index + 1] = Math.trunc(level * first.data[index + 1] + inverse * second.data[index + 1]);
				output.data[index + 2] = Math.trunc(level * first.data[index + 2] + inverse * second.data[index + 2]);
				output.data[index + 3] = Math.trunc(level * first.data[index + 3] + inverse * second.data[index + 3]);
			}
			result.context.putImageData(output, 0, 0);
			return result;
		}

		static maskWithColor(image: RasterImage, color: Rgba, mask: RasterImage, invertMask: boolean): RasterImage {
			const width = Math.min(image.width, mask.width);
			const height = Math.min(image.height, mask.height);
			const source = image.context.getImageData(0, 0, width, height);
			const maskData = mask.context.getImageData(0, 0, width, height);
			const result = new RasterImage(width, height);
			const output = result.context.createImageData(width, height);
			for (let index = 0; index < output.data.length; index += 4) {
				const maskLevelRaw = Math.trunc(this.normalizedGray(maskData.data, index) * color[3]);
				const maskLevel = invertMask ? 255 - maskLevelRaw : maskLevelRaw;
				const srcAlpha = 255 - maskLevel;
				const [r, g, b, a] = this.sourceOver(
					[source.data[index], source.data[index + 1], source.data[index + 2], source.data[index + 3]],
					[color[0], color[1], color[2], srcAlpha]
				);
				output.data[index] = r;
				output.data[index + 1] = g;
				output.data[index + 2] = b;
				output.data[index + 3] = a;
			}
			result.context.putImageData(output, 0, 0);
			return result;
		}

		static sourceOver(destination: Rgba, source: Rgba): Rgba {
			const sa = source[3];
			if (sa <= 0) return [...destination] as Rgba;
			if (sa >= 255 || destination[3] <= 0) return [...source] as Rgba;
			const da = destination[3];
			const outA = sa + Math.trunc((da * (255 - sa) + 127) / 255);
			if (outA <= 0) return [0, 0, 0, 0];
			const blend = (sc: number, dc: number): number => {
				const premultiplied = sc * sa + Math.trunc((dc * da * (255 - sa) + 127) / 255);
				return clamp(Math.trunc((premultiplied + Math.trunc(outA / 2)) / outA), 0, 255);
			};
			return [blend(source[0], destination[0]), blend(source[1], destination[1]), blend(source[2], destination[2]), clamp(outA, 0, 255)];
		}

		static createGaussianKernel(size: number): number[][] {
			if (size === 0) return [[1]];
			const sigma = size / 6;
			const resultSize = size * 2;
			const denominator = sigma * Math.sqrt(2 * Math.PI);
			const kernel = Array.from({ length: resultSize }, () => new Array<number>(resultSize).fill(0));
			let sum = 0;
			for (let x = 0; x < resultSize; x += 1) {
				const xd = Math.abs(size - x - 0.5);
				for (let y = 0; y < resultSize; y += 1) {
					const yd = Math.abs(size - y - 0.5);
					const d = Math.sqrt(xd * xd + yd * yd);
					const value = Math.exp(-(d * d) / (2 * sigma * sigma)) / denominator;
					kernel[y][x] = value;
					sum += value;
				}
			}
			for (const row of kernel) for (let x = 0; x < row.length; x += 1) row[x] /= sum;
			return kernel;
		}

		static getGaussianMode(kernelSize: number): number {
			if (kernelSize === 0) return 0;
			const sigma = kernelSize / 6;
			return 1 / (sigma * Math.sqrt(2 * Math.PI));
		}

		static createPositiveSincKernel(size: number, scale: number): number[][] {
			if (size === 0) return [[1]];
			const kernel = Array.from({ length: size }, () => new Array<number>(size).fill(0));
			let sum = 0;
			for (let x = 0; x < size; x += 1) {
				const xd = Math.abs(size / 2 - x - 0.5);
				for (let y = 0; y < size; y += 1) {
					const yd = Math.abs(size / 2 - y - 0.5);
					const valueAt = Math.sqrt(xd * xd + yd * yd) * scale;
					const sinc = valueAt === 0 ? 1 : Math.sin(valueAt) / valueAt;
					const value = Math.max(0, sinc);
					kernel[y][x] = value;
					sum += value;
				}
			}
			if (sum !== 0) for (const row of kernel) for (let x = 0; x < row.length; x += 1) row[x] /= sum;
			return kernel;
		}

		static convolveGrayscaleThenScale(image: RasterImage, kernel: number[][], scale: number): RasterImage {
			const width = image.width;
			const height = image.height;
			const input = image.context.getImageData(0, 0, width, height);
			const output = new RasterImage(width, height);
			const data = output.context.createImageData(width, height);
			const kh = kernel.length;
			const kw = kernel[0]?.length || 0;
			const oy = Math.floor(kh / 2);
			const ox = Math.floor(kw / 2);
			for (let y = 0; y < height; y += 1) {
				for (let x = 0; x < width; x += 1) {
					let sum = 0;
					for (let ky = 0; ky < kh; ky += 1) {
						const sy = y + ky - oy;
						if (sy < 0 || sy >= height) continue;
						for (let kx = 0; kx < kw; kx += 1) {
							const sx = x + kx - ox;
							if (sx < 0 || sx >= width) continue;
							const sourceOffset = (sy * width + sx) * 4;
							sum += this.normalizedGray(input.data, sourceOffset) * kernel[ky][kx];
						}
					}
					const level = clamp(Math.trunc(sum * scale * 255), 0, 255);
					const offset = (y * width + x) * 4;
					data.data[offset] = level;
					data.data[offset + 1] = level;
					data.data[offset + 2] = level;
					data.data[offset + 3] = 255;
				}
			}
			output.context.putImageData(data, 0, 0);
			return output;
		}

		static gaussianBlurGrayscale(image: RasterImage, blurLevel: number, scale = 1): RasterImage {
			if (blurLevel <= 0) return image.clone();
			const sigma = blurLevel / 6;
			const radius = Math.max(1, blurLevel);
			const kernel = new Float64Array(radius * 2);
			let sum = 0;
			for (let index = 0; index < kernel.length; index += 1) {
				const distance = Math.abs(radius - index - 0.5);
				const value = Math.exp(-(distance * distance) / (2 * sigma * sigma));
				kernel[index] = value;
				sum += value;
			}
			for (let index = 0; index < kernel.length; index += 1) kernel[index] /= sum;
			const width = image.width;
			const height = image.height;
			const input = image.context.getImageData(0, 0, width, height);
			const horizontal = new Float32Array(width * height);
			const outputValues = new Float32Array(width * height);
			for (let y = 0; y < height; y += 1) {
				for (let x = 0; x < width; x += 1) {
					let value = 0;
					for (let k = 0; k < kernel.length; k += 1) {
						const sx = x + k - radius;
						if (sx < 0 || sx >= width) continue;
						value += this.normalizedGray(input.data, (y * width + sx) * 4) * kernel[k];
					}
					horizontal[y * width + x] = value;
				}
			}
			for (let y = 0; y < height; y += 1) {
				for (let x = 0; x < width; x += 1) {
					let value = 0;
					for (let k = 0; k < kernel.length; k += 1) {
						const sy = y + k - radius;
						if (sy < 0 || sy >= height) continue;
						value += horizontal[sy * width + x] * kernel[k];
					}
					outputValues[y * width + x] = value;
				}
			}
			const result = new RasterImage(width, height);
			const resultData = result.context.createImageData(width, height);
			for (let pixel = 0; pixel < outputValues.length; pixel += 1) {
				const value = clamp(Math.trunc(outputValues[pixel] * scale * 255), 0, 255);
				const offset = pixel * 4;
				resultData.data[offset] = value;
				resultData.data[offset + 1] = value;
				resultData.data[offset + 2] = value;
				resultData.data[offset + 3] = 255;
			}
			result.context.putImageData(resultData, 0, 0);
			return result;
		}

		static blurAndScale(image: RasterImage, blurLevel: number, scale: number): RasterImage {
			return this.gaussianBlurGrayscale(image, blurLevel, scale);
		}

		static applyColorMask(context: RasterContext, mask: RasterImage, color: Rgba, x = 0, y = 0, inverse = false): void {
			const data = mask.context.getImageData(0, 0, mask.width, mask.height);
			const overlay = new RasterImage(mask.width, mask.height);
			const output = overlay.context.createImageData(mask.width, mask.height);
			for (let offset = 0; offset < output.data.length; offset += 4) {
				let alpha = this.gray(data.data, offset) / 255;
				if (inverse) alpha = 1 - alpha;
				output.data[offset] = color[0];
				output.data[offset + 1] = color[1];
				output.data[offset + 2] = color[2];
				output.data[offset + 3] = clamp(Math.trunc(alpha * color[3]), 0, 255);
			}
			overlay.context.putImageData(output, 0, 0);
			context.drawImage(overlay.canvas, x, y);
		}

		static multiplyMask(image: RasterImage, allowedMask: RasterImage): RasterImage {
			const width = Math.min(image.width, allowedMask.width);
			const height = Math.min(image.height, allowedMask.height);
			const source = image.context.getImageData(0, 0, width, height);
			const allowed = allowedMask.context.getImageData(0, 0, width, height);
			const result = new RasterImage(width, height);
			const output = result.context.createImageData(width, height);
			for (let offset = 0; offset < output.data.length; offset += 4) {
				const multiplier = this.normalizedGray(allowed.data, offset);
				const level = clamp(Math.trunc(this.gray(source.data, offset) * multiplier), 0, 255);
				output.data[offset] = level;
				output.data[offset + 1] = level;
				output.data[offset + 2] = level;
				output.data[offset + 3] = 255;
			}
			result.context.putImageData(output, 0, 0);
			return result;
		}

		static invertMask(mask: RasterImage): RasterImage {
			const source = mask.context.getImageData(0, 0, mask.width, mask.height);
			const result = new RasterImage(mask.width, mask.height);
			const output = result.context.createImageData(mask.width, mask.height);
			for (let offset = 0; offset < output.data.length; offset += 4) {
				const value = 255 - this.gray(source.data, offset);
				output.data[offset] = value;
				output.data[offset + 1] = value;
				output.data[offset + 2] = value;
				output.data[offset + 3] = 255;
			}
			result.context.putImageData(output, 0, 0);
			return result;
		}

		static colorizeMulti(base: RasterImage, regionIndex: Int32Array, regions: Map<number, Rgba>, algorithm: RenderSettings['landColorizeAlgorithm']): RasterImage {
			if (algorithm === 'none') return base.clone();
			const source = base.context.getImageData(0, 0, base.width, base.height);
			const result = new RasterImage(base.width, base.height);
			const output = result.context.createImageData(base.width, base.height);
			const hsvCache = new Map<number, [number, number, number]>();
			for (const [id, color] of regions) hsvCache.set(id, rgbToHsv(color[0], color[1], color[2]));
			for (let pixel = 0; pixel < regionIndex.length; pixel += 1) {
				const offset = pixel * 4;
				const hsv = hsvCache.get(regionIndex[pixel]);
				if (!hsv) {
					output.data.set(source.data.subarray(offset, offset + 4), offset);
					continue;
				}
				const level = this.normalizedGray(source.data, offset);
				let value = hsv[2];
				if (algorithm === 'algorithm2') {
					const intensity = hsv[2] * 255;
					value = ((intensity / 255) * (intensity + 2 * level * (255 - intensity))) / 255;
				} else if (algorithm === 'algorithm3') {
					if (hsv[2] < 0.5) value = level * (hsv[2] * 2);
					else {
						const range = (1 - hsv[2]) * 2;
						value = range * level + (1 - range);
					}
				}
				const rgb = hsvToRgb(hsv[0], hsv[1], clamp(value, 0, 1));
				output.data[offset] = rgb[0];
				output.data[offset + 1] = rgb[1];
				output.data[offset + 2] = rgb[2];
				output.data[offset + 3] = 255;
			}
			result.context.putImageData(output, 0, 0);
			return result;
		}

		static binaryMaskFromCanvas(canvas: HTMLCanvasElement): RasterImage {
			const source = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
			const result = new RasterImage(canvas.width, canvas.height);
			const output = result.context.createImageData(canvas.width, canvas.height);
			for (let offset = 0; offset < output.data.length; offset += 4) {
				const value = source.data[offset + 3] > 0 || source.data[offset] > 127 ? 255 : 0;
				output.data[offset] = value;
				output.data[offset + 1] = value;
				output.data[offset + 2] = value;
				output.data[offset + 3] = 255;
			}
			result.context.putImageData(output, 0, 0);
			return result;
		}
	}
}
