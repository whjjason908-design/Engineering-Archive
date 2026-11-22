"""Create an isolated UI demo using bundled, entirely fictional documents."""
import argparse
from pathlib import Path
import shutil

from ea_stage_a.inbox import Inbox
from ea_stage_a.store import Archive, ArchiveError, CODE_ROOT


EXTENDED = [
    # (title, summary, files, categories, content_date, tags as (name, group), notes)
    ('UART 鮑率誤差估算筆記', '整數除頻造成的鮑率誤差，以及改善方向。', ['uart_baud_notes_fictional.md'], ['學習筆記', '技術資料'], '2026-09-03',
     [('通訊', '主題'), ('鮑率', '')], '下次和對端確認容許誤差。\n溫度變化的影響還沒量。'),
    ('電源實驗紀錄 10/21', '5 V 電源在 40 分鐘內的電壓、電流紀錄。', ['bench_power_2026-10-21_fictional.log'], ['實驗紀錄'], '2026-10-21',
     [('電源', '主題'), ('量測', '類型')], ''),
    ('溫度掃描：電流與溫升', '100 到 1000 mA 的溫升數據，ambient 25°C。', ['thermal_sweep_fictional.csv'], ['實驗紀錄'], '2026-10-19',
     [('溫度', '主題'), ('量測', '類型')], '800 mA 以上溫升明顯變陡，之後要對照散熱片版本。'),
    ('電源預算表', '各區塊典型與最大電流，含合計公式。', ['power_budget_fictional.xlsx'], ['技術資料'], '2026-10-02',
     [('電源', '主題'), ('預算', '')], ''),
    ('設計審查簡報（無內嵌預覽）', '三頁的審查重點：散熱路徑與測試點位置。這份簡報沒有內嵌預覽圖，用來看一般簡報的封面效果。', ['design_review_fictional.pptx'], ['同事分享'], '2026-10-25',
     [('審查', '類型'), ('散熱', '主題')], ''),
    ('量測程序書 v0.3', '接地、電源設定、靜態電流與測試點量測的步驟。', ['test_procedure_fictional.docx'], ['流程與規範'], '2026-09-28',
     [('程序', '類型'), ('量測', '類型')], ''),
    ('治具實拍', 'JPEG 照片，用來確認一般相片的封面與放大顯示。', ['fixture_photo_fictional.jpg'], ['設計參考'], '2026-10-11',
     [('治具', '主題'), ('照片', '')], ''),
    ('示波器擷取：上升時間', '上升沿約 40 ns，振鈴不明顯。', ['scope_capture_fictional.png'], ['實驗紀錄'], '2026-10-22',
     [('示波器', '儀器'), ('波形', '')], '探棒接地線太長時會出現振鈴，這張是用短接地彈簧量的。'),
    ('元件摘要', '穩壓器、感測器與連接器的重點規格。', ['component_summary_fictional.pdf'], ['技術資料'], '',
     [('元件', '')], ''),
    ('這是一個非常長的標題，用來測試卡片與詳情面板在標題過長時能否正確省略與換行', '檔名也非常長，同時有很多不同分組的標籤。', ['very_long_filename_for_layout_testing_of_a_fictional_measurement_report_rev_C_final_v2.txt'], [], '2026-08-30',
     [('版面', '測試'), ('長標題', '測試'), ('長檔名', '測試'), ('量測', '類型'), ('報告', '類型'), ('電源', '主題'), ('溫度', '主題'), ('待確認', '')], ''),
    ('週會備忘：下週要確認的三件事', '', [], ['個人備忘'], '2026-11-10', [('待辦', '')],
     '1. 電源預算表的 Radio 最大電流是否已更新。\n2. 量測程序書要補上探棒接地的說明。\n3. 溫度掃描要用新散熱片再做一次，條件維持 ambient 25°C。\n\n這張卡片只有筆記，沒有附件，用來看長筆記在詳情裡的閱讀效果。'),
    ('溫升實驗完整資料', '一次實驗產生的數據、波形、預算與程序放在同一張卡片。', ['thermal_sweep_fictional.csv', 'scope_capture_fictional.png', 'power_budget_fictional.xlsx', 'test_procedure_fictional.docx'],
     ['實驗紀錄', '資料集合'], '2026-10-23', [('溫度', '主題'), ('電源', '主題')], ''),
]


def add_extended(archive, output):
    """Twelve more organised cards and three more inbox files, all fictional."""
    sources = output / 'synthetic_sources'
    shutil.copytree(Path(__file__).parent / 'samples' / 'extended', sources, dirs_exist_ok=True)
    for title, summary, files, categories, content_date, tags, notes in reversed(EXTENDED):
        archive.save({'title': title + '｜虛構', 'summary': summary, 'notes': notes, 'categories': categories,
                      'content_date': content_date, 'tags': [{'name': n, 'group': g} for n, g in tags],
                      'attachments': [{'path': str(sources / name)} for name in files]})
    watched = output / 'watched_synthetic' / 'arrived_later'
    shutil.copytree(Path(__file__).parent / 'samples' / 'extended_inbox', watched)
    tick = [5000.0]
    inbox = Inbox(archive, clock=lambda: tick[0])
    inbox.scan(); tick[0] += 3; result = inbox.scan()
    if result['added'] != 3 or result['errors']:
        raise ArchiveError('demo_incomplete', str(result))
    # A fictional Copilot answer to try AI import with; it updates the three inbox cards above.
    shutil.copytree(Path(__file__).parent / 'samples' / 'ai_import', output / 'ai_import_example')


def create_ui_demo(output, extended=False):
    output=Path(output).expanduser().absolute()
    if output.resolve().is_relative_to(CODE_ROOT):
        raise ArchiveError('data_in_code')
    output.mkdir(parents=True, exist_ok=False)
    sources=output/'synthetic_sources'
    shutil.copytree(Path(__file__).parent/'samples'/'ui',sources)
    archive=Archive(output/'archive')
    root=output/'watched_synthetic';root.mkdir()
    (root/'synthetic_incoming.txt').write_text('ENTIRELY SYNTHETIC: awaiting organization.')
    (root/'new_subfolder').mkdir()
    (root/'new_subfolder'/'synthetic_new.csv').write_text('synthetic_case,value\nA,12\n')
    tick=[1000.0];inbox=Inbox(archive,clock=lambda:tick[0]);inbox.add_root(root)
    inbox.scan();tick[0]+=3;result=inbox.scan()
    if result['added']!=2 or result['errors']:
        raise ArchiveError('demo_incomplete',str(result))
    items=[
        ('散熱風扇評估｜虛構簡報','以虛構案例展示測試目的、比較方向與觀察。適合試看簡報卡片的辨識方式。',['synthetic_cooling.pptx'],['散熱','評估方法','示範資料']),
        ('溫度與轉速紀錄｜虛構表格','兩組完全虛構的讀值，示範試算表的整理與查閱。',['synthetic_readings.xlsx'],['量測','溫度']),
        ('組裝檢查清單｜虛構文件','包含檢查治具、對齊樣品、記錄觀察等虛構步驟。',['synthetic_checklist.docx'],['流程','檢查清單']),
        ('治具外觀｜虛構圖片','簡單幾何圖形組成的示範圖，不對應任何真實產品。',['synthetic_fixture.png'],['治具','圖片']),
        ('序列通訊學習筆記｜虛構','關於 ACK 的簡短示範文字，用來試搜尋與文字卡片。',['synthetic_protocol.txt'],['通訊','ACK']),
        ('測試資料包｜虛構 ZIP','包含一份虛構說明文字，示範 ZIP 附件的呈現。',['synthetic_bundle.zip'],['資料包']),
        ('評估資料集合｜虛構','將相關簡報與數據放在同一卡片，保留各自的附件連結。',['synthetic_cooling.pptx','synthetic_readings.xlsx'],['文件集合','散熱']),
        ('下次想確認的事｜虛構筆記','只寫文字也可以存。試著編輯內容或新增自己的標籤。',[],['待辦']),
    ]
    classification = [
        (['實驗紀錄','同事分享'], '2026-10-08'),
        (['實驗紀錄'], '2026-10-12'),
        (['流程與規範'], '2026-09-20'),
        (['設計參考'], '2026-10-10'),
        (['學習筆記'], '2026-08-18'),
        (['資料集合'], ''),
        (['實驗紀錄','資料集合'], '2026-10-15'),
        (['個人備忘'], ''),
    ]
    for (title,summary,files,tags),(categories,content_date) in reversed(list(zip(items,classification))):
        archive.save({'title':title,'summary':summary,'categories':categories,'content_date':content_date,'tags':[{'name':t} for t in tags],
                      'attachments':[{'path':str(sources/name)} for name in files]})
    if extended:
        add_extended(archive, output)
    return archive


def build_default_demo():
    """Rebuild the demo in Data\\Demo, replacing the previous one, so demo runs never pile up."""
    from ea_web.config import DEMO_MARKER, reset_demo
    target = reset_demo()
    try:
        archive = create_ui_demo(target, extended=True)
    except BaseException:
        shutil.rmtree(target, ignore_errors=True)    # reset_demo emptied this spot, so anything here is from this run
        raise
    (target / DEMO_MARKER).write_text('Created by Try_Synthetic_Demo. Everything here is fictional and is replaced on the next demo run.\n', encoding='utf-8')
    return archive


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--output', help='Build the demo here instead of Data\\Demo (must not exist yet)')
    p.add_argument('--launch', action='store_true')
    args = p.parse_args()
    try:
        archive = create_ui_demo(args.output, extended=True) if args.output else build_default_demo()
        counts = archive.counts()
        print(f"Synthetic demo: {counts['classified']} organised + {counts['unclassified']} inbox cards. Data:", archive.directory)
        if args.launch:
            from ea_web.app import main
            raise SystemExit(main(str(archive.directory)))
    except (OSError, ArchiveError) as e:
        p.exit(1, str(e) + '\n')
