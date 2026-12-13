"""With docs/ served locally, run this check with Playwright and its Chromium installed."""
import argparse
from urllib.parse import urljoin

from playwright.sync_api import sync_playwright


def nodes(page, step):
    return page.locator(f'.gen-node[data-step="{step}"]').evaluate_all('''groups => groups.map(group => {
        const dot = group.querySelector('circle');
        return [group.dataset.id, dot.cx.baseVal.value, dot.cy.baseVal.value];
    })''')


def verify(page, url):
    legacy = urljoin(url, '../generation.html')
    bookmark = '?case=ambulatory&source=bookmark#generation-step'
    page.goto(legacy + bookmark)
    page.wait_for_url(url + bookmark)
    page.locator('#generation-lab').wait_for()
    assert page.locator('#generation-case').input_value() == 'ambulatory'
    assert 0 <= page.locator('#generation-step').bounding_box()['y'] < page.viewport_size['height']
    page.locator('#generation-case').select_option('wellness')
    lab = urljoin(url, '../tutorial.html?case=wellness#trajectory-map')
    for link in ['#return-to-lab', '#compare-in-lab']:
        assert page.locator(link).evaluate('link => link.href') == lab
    page.locator('#return-to-lab').click()
    page.locator('#patient').wait_for()
    assert page.url == lab
    assert page.locator('#patient').input_value() == 'wellness'

    for suffix, expected in [('?case=ambulatory', 'ambulatory'), ('?case=unknown', 'three-visits'), ('', 'three-visits')]:
        page.goto(url + suffix)
        page.locator('#generation-lab').wait_for()
        assert page.locator('#generation-case').input_value() == expected
    before = nodes(page, 0)
    choices = page.locator('#candidate-list input').evaluate_all('inputs => inputs.map(input => input.value)')
    assert choices == [token for token, x, y in before]
    assert before[0][2] < before[1][2] < before[2][2]

    for rank, (token, x, y) in enumerate(before):
        page.locator('#candidate-list input').nth(rank).check()
        assert nodes(page, 0) == before
        page.locator('#generation-append').click()
        assert nodes(page, 0) == before
        assert page.locator('.gen-taken').get_attribute('data-id') == token
        edges = page.locator('.gen-node[data-step="1"] path:first-of-type')
        assert edges.evaluate_all('paths => paths.map(p => p.getPointAtLength(0).y)') == [y, y, y]
        page.locator('#generation-undo').click()
        assert nodes(page, 0) == before

    page.locator('.gen-node[data-step="0"]').first.press('Enter')
    page.locator('#generation-append').click()
    page.locator('.gen-node[data-step="0"]').last.press('Enter')
    assert page.locator('#generation-step').inner_text() == 'Revisit this decision'
    page.locator('#generation-append').click()
    assert nodes(page, 0) == before
    assert page.locator('.gen-taken').get_attribute('data-id') == choices[-1]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Verify the generator preserves ranked branches after selection and when revisiting.')
    parser.add_argument('url', help='URL of the served lab/generate.html page')
    parser.add_argument('--chromium', help='Path to an existing Chromium executable')
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium)
        for width in [1280, 375]:
            page = browser.new_page(viewport={'width': width, 'height': 800})
            verify(page, args.url)
            page.close()
        fallback = browser.new_page(java_script_enabled=False)
        fallback.goto(urljoin(args.url, '../generation.html'))
        fallback.get_by_role('link', name='Open the generator').click()
        assert fallback.url == args.url
        browser.close()
    print('Verified bookmarked routes, case navigation, ranked branches, undo and keyboard revisits on desktop and mobile.')
