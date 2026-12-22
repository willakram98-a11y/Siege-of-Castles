import React, { useEffect, useState } from 'react';
import { initGame } from './game/engine.js';
import { Maximize2, Minimize2, Info } from 'lucide-react';

export default function App() {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    // Initialize the game engine after DOM mounts
    const timer = setTimeout(() => {
      initGame();
    }, 50);

    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  return (
    <>
      <div id="app" dir="rtl">
        <header id="top">
          <div id="resBar"></div>
          <div className="row2">
            <div className="hpw">
              <span>🏰 قلعتك</span>
              <div className="hpb"><i id="hpMe"></i></div>
            </div>
            <div id="clock">00:00</div>
            <div className="hpw">
              <span>🏯 قلعة العدو</span>
              <div className="hpb en"><i id="hpEn"></i></div>
            </div>
            <button type="button" className="ib" id="btnSpeed" title="السرعة">×1</button>
            <button type="button" className="ib" id="btnPause" title="إيقاف مؤقت">⏸</button>
            <button 
              type="button"
              className="ib flex items-center justify-center" 
              onClick={toggleFullscreen}
              title={isFullscreen ? 'تصغير الشاشة' : 'ملء الشاشة'}
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
            <button
              type="button"
              className="ib flex items-center justify-center text-amber-400"
              onClick={() => setShowGuide(true)}
              title="دليل اللعبة"
            >
              <Info size={15} />
            </button>
          </div>
        </header>

        <main id="stage">
          <canvas id="gl" style={{ display: 'none' }}></canvas>
          <canvas id="cv"></canvas>

          <div id="placeBar" className="hidden">
            <span id="placeTxt"></span>
            <button type="button" id="pRot" title="تدوير">↻</button>
            <button type="button" id="pOk">✔ ابنِ</button>
            <button type="button" id="pNo">✖</button>
          </div>

          <div id="zoomBox">
            <button type="button" id="zAlert" className="hidden" title="تنبيه هجوم" aria-label="تنبيه هجوم">📍</button>
            <button type="button" id="zBuild" title="البناء" aria-label="البناء">🏗️</button>
            <button type="button" id="zCmd" title="الأوامر" aria-label="الأوامر">🎯<b id="selCount" className="hidden"></b></button>
            <button type="button" id="zSelect" title="تحديد بالسحب (مستطيل التحديد)" aria-label="تحديد بالسحب">⛶</button>
            <button type="button" id="zHome" title="الذهاب للقلعة" aria-label="الذهاب للقلعة">🏰</button>
          </div>

          <div id="toast"></div>
        </main>

        <footer id="panel">
          <div id="drawerBar" className="hidden">
            <div id="drawerHdr">
              <span id="drawerTitle"></span>
              <button type="button" id="drawerClose" title="إغلاق" aria-label="إغلاق">✖</button>
            </div>
            <div id="tabBody"></div>
          </div>
          <div id="structBar" className="hidden"></div>
        </footer>
      </div>

      <div id="ov">
        <div className="box" id="ovBox"></div>
      </div>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" dir="rtl">
          <div className="bg-gradient-to-b from-[#1f2836] to-[#151c26] border border-[#3d4b60] rounded-2xl p-6 max-w-lg w-full text-right shadow-2xl max-h-[85vh] overflow-y-auto">
            <h2 className="text-2xl font-bold text-amber-400 mb-2 border-b border-[#2b3646] pb-2">🏰 دليل لعبة حصار القلاع</h2>
            
            <div className="space-y-4 text-sm text-slate-300 leading-relaxed my-4">
              <div>
                <h3 className="font-bold text-amber-300 text-base mb-1">🏛️ الاقتصاد والسكان والموارد</h3>
                <ul className="list-disc pr-5 space-y-1">
                  <li><strong>مركز المدينة (الحصن):</strong> قلب قاعدتك، يدرّب <strong>العمال</strong> لجمع الموارد وبناء وإصلاح المنشآت.</li>
                  <li><strong>المنزل:</strong> يرفع الحد الأقصى للسكان (+6) حتى الحد الأقصى العام <strong>1000</strong>، بينما الحد الأقصى لكل مورد هو <strong>1000</strong>.</li>
                  <li><strong>المزرعة:</strong> يعمل فيها العمال لإنتاج <strong>الطعام</strong> الضروري لتدريب القوات.</li>
                  <li><strong>المناجم الاستراتيجية:</strong> منشآت استراتيجية ثابتة على الخريطة؛ استولِ عليها بقواتك لتنقل <strong>البغال</strong> الذهب والحديد والحجر إلى مركز مدينتك تلقائياً.</li>
                </ul>
              </div>

              <div>
                <h3 className="font-bold text-amber-300 text-base mb-1">⚔️ مباني الإنتاج العسكري (التبعية)</h3>
                <p className="mb-1">لا يمكن تدريب أي وحدة متقدمة إلا بعد تشييد مبناها المخصص:</p>
                <ul className="list-disc pr-5 space-y-1">
                  <li><strong>الثكنات:</strong> الرماح (مضاد للفرسان)، السيافون، والسيافون الثقيلون.</li>
                  <li><strong>ميدان الرماية:</strong> الرماة والنشابون الخارقون للدروع.</li>
                  <li><strong>الإصطبل:</strong> الفرسان السريعون المدرّعون.</li>
                  <li><strong>ورشة العمل:</strong> الباليستا و<strong>المنجنيق</strong>.</li>
                  <li><strong>دار البناء (على ضفة الخندق):</strong> قوارب الصيد (لجمع الطعام) والسفن الحربية.</li>
                </ul>
              </div>

              <div>
                <h3 className="font-bold text-amber-300 text-base mb-1">🏰 الدفاع والحصار</h3>
                <ul className="list-disc pr-5 space-y-1">
                  <li><strong>الأبراج:</strong> دفاع متين بعيد المدى — حدّد الرماة أو النشابين وانقر على برجك لإدخالهم داخله ومضاعفة نيرانه.</li>
                  <li><strong>الأسوار:</strong> لا يمكن تدمير قطع الأسوار إلا باستخدام <strong>المنجنيق</strong>، ويمكن لعمالك إصلاح الأسوار والأبواب المتضررة.</li>
                </ul>
              </div>

              <div>
                <h3 className="font-bold text-amber-300 text-base mb-1">🎯 التحكم ونقطة التجمع</h3>
                <p>استخدم أيقونتي <strong>🏗️</strong> للبناء و<strong>🎯</strong> للأوامر على الجانب، و<strong>⛶</strong> (أو حرف <strong>S</strong>) لتحديد مجموعة وحدات بمستطيل، والقرص بالإصبعين أو عجلة الفأرة للتكبير والتصغير، واضغط على أي مبنى في الخريطة لعرض وحداته وتعيين <strong>🚩 نقطة التجمع</strong>.</p>
              </div>
            </div>

            <button 
              className="w-full h-11 bg-gradient-to-r from-amber-500 to-amber-700 text-slate-900 font-bold rounded-xl text-base shadow hover:brightness-110 active:scale-95 transition cursor-pointer"
              onClick={() => setShowGuide(false)}
            >
              فهمت، العودة للعبة
            </button>
          </div>
        </div>
      )}
    </>
  );
}
