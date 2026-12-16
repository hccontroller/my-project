"""
Windows 系统 OCR 引擎（WinRT）
------------------------------------------------------------------
用 Windows 10/11 自带的 OCR（zh-Hans-CN 中文包）识别图片，
无需打包模型、无需 onnxruntime —— 用户电脑是中文系统就自带。

把识别结果转成与 rapidocr 相同的格式 [(x, y, text, score)]，
供 pdf_bank.parse_ocr_items 按坐标还原表格行。
"""
import os
import tempfile


def available():
    """本机是否有中文 OCR 引擎。"""
    try:
        from winrt.windows.media.ocr import OcrEngine
        from winrt.windows.globalization import Language
        langs = [l.language_tag for l in OcrEngine.available_recognizer_languages]
        return any(l.startswith('zh') for l in langs)
    except Exception:
        return False


class WinOcrEngine:
    def __init__(self):
        from winrt.windows.media.ocr import OcrEngine
        from winrt.windows.globalization import Language
        self._engine = OcrEngine.try_create_from_language(Language('zh-Hans-CN'))
        if self._engine is None:
            raise RuntimeError('Windows 中文 OCR 引擎不可用，请确认系统已安装中文语言包')

    def __call__(self, image):
        """接受 PIL.Image / numpy / 路径，返回 (items, elapsed)。

        与 rapidocr 接口保持一致：items = [(x, y, text, score)]。
        """
        import time
        t0 = time.time()
        from PIL import Image
        from winrt.windows.graphics.imaging import (
            SoftwareBitmap, BitmapPixelFormat, BitmapAlphaMode)

        if isinstance(image, str):
            image = Image.open(image)
        elif not isinstance(image, Image.Image):
            # numpy 数组（rapidocr 风格调用）
            image = Image.fromarray(image)
        image = image.convert('RGB')
        w, h = image.size
        # PIL RGB → WinRT BGRA8
        r, g, b = image.split()
        bgra = Image.merge('RGBA', (b, g, r, Image.new('L', (w, h), 255))).tobytes()
        sb = SoftwareBitmap.create_copy_from_buffer(
            bgra, BitmapPixelFormat.BGRA8, w, h, BitmapAlphaMode.PREMULTIPLIED)

        result = self._engine.recognize_async(sb).get()
        out = []
        for line in result.lines:
            for word in line.words:
                rect = word.bounding_rect
                x = rect.x + rect.width / 2.0
                y = rect.y + rect.height / 2.0
                text = word.text.strip()
                if not text:
                    continue
                # Windows OCR 把汉字拆成单字，去掉字间空格
                text = text.replace(' ', '')
                out.append((x, y, text, 0.9))
        return out, time.time() - t0


if __name__ == '__main__':
    import sys
    print('available:', available())
    e = WinOcrEngine()
    items = e(sys.argv[1])
    print('items', len(items))
    for it in items[:20]:
        print(it)
