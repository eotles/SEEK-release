"""With docs/ served locally, check the patient forecast inspector using Playwright."""
import argparse
import re

from playwright.sync_api import expect, sync_playwright


def table_filter(page, value):
    page.locator('.mh-nav select').select_option(value=value)


def select_token(page, draw, position):
    page.get_by_role('combobox', name='Draw', exact=True).select_option(index=draw - 1)
    field = page.get_by_role('spinbutton', name='Token position')
    field.fill(str(position))
    field.press('Enter')


def cell_point(page):
    """Coordinates of the inspected cell within the actual responsive canvas."""
    return page.locator('.mh-cursor').evaluate('''cursor => {
        const mark = cursor.getBoundingClientRect();
        const chart = cursor.parentElement.querySelector('canvas').getBoundingClientRect();
        return {x: mark.left + mark.width / 2 - chart.left,
                y: mark.top + mark.height / 2 - chart.top};
    }''')


def verify_two_token_diagnosis(page, url, touch):
    # Two draws independently produce J32.9 after 22 days. Its two fragments
    # are distinguishable even though they encode the same outcome.
    page.goto(url + '?patient=ED-02&horizon=60')
    table_filter(page, 'sinusitis')
    select_token(page, 21, 7)
    expect(page.locator('.mh-token-id code')).to_have_text('ICD10CM//4-5//9')
    point = cell_point(page)
    select_token(page, 28, 6)
    canvas = page.locator('.mh-chart canvas')
    tip = page.locator('.mh-tooltip')
    if touch:
        # Scrolling can shift the plot between a touch and its synthetic click.
        # Reproduce the layout shift so a tap still selects the original cell.
        canvas.evaluate('''canvas => canvas.addEventListener('touchend', () => {
            canvas.parentElement.style.transform = 'translateY(15px)';
        }, {once: true})''')
        canvas.tap(position=point)
    else:
        canvas.hover(position=point)
        expect(page.locator('.mh-location')).to_have_text('Draw 28 · Token 6')
    expect(tip).to_contain_text(re.compile(r'Draw 21.*(?:token|position) 7', re.I))
    expect(tip).to_contain_text('ID 288')
    expect(tip).to_contain_text(re.compile(r'sinusitis', re.I))
    if not touch:
        canvas.click(position=point)
    expect(page.locator('.mh-location')).to_have_text('Draw 21 · Token 7')
    expect(page.locator('.mh-token-id a')).to_have_text('ID 288')
    if touch:
        canvas.evaluate("canvas => canvas.parentElement.style.transform = ''")
    canvas.focus()
    canvas.press('ArrowLeft')
    expect(page.locator('.mh-token-id a')).to_have_text('ID 349')
    expect(page.locator('.mh-evidence')).to_contain_text(re.compile(r'6\s*[–-]\s*7'))
    page.get_by_role('button', name='Next outcome occurrence').click()
    expect(page.locator('.mh-location')).to_have_text('Draw 28 · Token 6')
    select_token(page, 21, 2)
    expect(page.locator('.mh-readout')).to_contain_text(re.compile('ambulatory visit.*No match for chronic sinusitis', re.I))
    page.locator('.mh-evidence').get_by_role('button', name=re.compile(r'6\s*[–-]\s*7')).click()
    expect(page.locator('.mh-location')).to_have_text('Draw 21 · Token 6')


def verify_row_outcomes(page, url):
    page.goto(url + '?patient=ED-08&horizon=30')
    table_filter(page, 'ambulatory')
    # Multiple visits in one draw count once for the binary estimate.
    expect(page.locator('.mh-match-count')).to_contain_text(re.compile('46 occurrences.*5 draws'))
    for status, expected in [('present', 5), ('absent', 21), ('unknown', 6)]:
        expect(page.locator(f'.mh-row-status[data-status="{status}"]')).to_have_count(expected)
    draw = page.get_by_role('combobox', name='Draw', exact=True)
    for number, status in [(9, 'present'), (1, 'absent'), (3, 'unresolved')]:
        draw.select_option(index=number - 1)
        expect(page.locator('.mh-evidence')).to_contain_text(re.compile(status, re.I))
    table_filter(page, 'all')
    all_outcomes = page.locator('.mh-evidence')
    expect(all_outcomes).to_contain_text(re.compile('Present by day 30.*Hemoglobin A1c', re.I))
    expect(all_outcomes).to_contain_text(re.compile('Unresolved by day 30.*Ambulatory visit', re.I))
    page.get_by_label('Prediction horizon').select_option('7')
    expect(page.locator('.mt-estimates h2')).to_contain_text('7 days')
    page.get_by_role('combobox', name='Synthetic patient').select_option('ED-07')
    expect(page.locator('.mh-chart canvas')).to_be_hidden()
    expect(page.get_by_role('spinbutton', name='Token position')).to_be_disabled()
    expect(page.locator('.mh-evidence')).to_contain_text(re.compile('absent', re.I))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', help='URL of the served experiments.html page')
    parser.add_argument('--chromium', help='Path to a Chromium executable')
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium)
        for width, touch in [(1280, False), (375, True)]:
            page = browser.new_page(viewport={'width': width, 'height': 800}, has_touch=touch)
            verify_two_token_diagnosis(page, args.url, touch)
            verify_row_outcomes(page, args.url)
            page.close()
        browser.close()
    print('Verified patient forecast inspection on desktop and touch layouts.')
