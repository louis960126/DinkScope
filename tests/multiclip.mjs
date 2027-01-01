import { withVideo } from './mediaSession.mjs'
import { readFile, stat } from 'node:fs/promises'
import assert from 'node:assert/strict'

await withVideo(
  '.work/test-sport.mp4',
  async ({ page, windows, label, btn, click, nativeDownloads, exportFile }) => {
    await click('多段分析')
    await click('掃描動作')
    await page.locator('.seq-range').first().waitFor({ timeout: 75000 })
    const found = await page.locator('.seq-range').allTextContents()
    console.log('Scan found:', found)
    assert(found.some((x) => x.match(/00:2[4-6].*00:29/)))
    assert.equal(await page.locator('.seq-item input:checked').count(), 0)
    await click('預覽片段 1')
    await page.waitForFunction(() => document.querySelector('video').paused === false)
    await click('暫停')
    await click('清空')
    await click('清空清單')
    await label('起點（秒）').fill('25.2')
    await label('終點（秒）').fill('29.6')
    await click('加入目前選段')
    const seek = async (t) => {
      await label('影片時間').fill(String(t))
      await page.waitForFunction(
        (t) =>
          Math.abs(document.querySelector('video').currentTime - t) < 0.01 &&
          !document.querySelector('video').seeking,
        t,
      )
    }
    await seek(27.4)
    await click('拆分')
    await click('合併下一段')
    await click('確定合併')
    assert.equal(await page.locator('.seq-range').count(), 1)
    await seek(27.4)
    await click('拆分')
    await click('全部勾選')
    assert.equal(await page.locator('.seq-item input:checked').count(), 2)
    for (const width of windows ? [await page.evaluate(() => innerWidth)] : [320, 390, 740, 890, 1280]) {
      if (!windows) await page.setViewportSize({ width, height: 880 })
      await page.waitForTimeout(100)
      const sw = await page.evaluate(() => document.documentElement.scrollWidth)
      assert(sw <= width, 'overflow at ' + width + ', got ' + sw)
      if (!windows && (width === 390 || width === 1280))
        await page.screenshot({ fullPage: true, path: 'test-results/segments-' + width + '.png' })
    }
    await click('回合、球員與正反手')
    await label('本拍球員').selectOption('self')
    for (const [t, res] of [
      [26, '延續'],
      [28, '掛網'],
    ]) {
      await seek(t)
      await label('本拍正反手').selectOption('forehand')
      await click(res)
    }
    await click('匯出無聲精華')
    const reel = await exportFile('製作精華影片', /^DinkScope-reel-[\da-f-]+\.(?:mp4|webm)$/i)
    const bytes = await stat(reel)
    assert(bytes.size > 5000)
    console.log('Highlight saved', reel.split('.').at(-1), bytes.size)
    await click('分析並儲存 2 段')
    await click('開始批次分析')
    await page.waitForFunction(() => document.querySelector('.controls progress')?.value > 0.01, null, {
      timeout: 60000,
    })
    await click('取消')
    await page.locator('.controls progress').waitFor({ state: 'detached' })
    await click('分析並儲存 2 段')
    await click('開始批次分析')
    await page
      .getByText(/已儲存 2 段至紀錄庫/)
      .first()
      .waitFor({ timeout: 150000 })
    await click('紀錄庫')
    await btn('捨棄並離開').or(btn('影片分析 2')).waitFor()
    if (await btn('捨棄並離開').isVisible()) await click('捨棄並離開')
    await btn('影片分析 2').waitFor()
    await page.reload()
    await click('紀錄庫')
    await btn('影片分析 2').waitFor()
    const path = await exportFile('匯出球員資料', /^DinkScope-\d+\.json$/)
    const { clips } = JSON.parse(await readFile(path, 'utf8'))
    clips.sort((a, b) => a.start - b.start)
    assert.equal(clips.length, 2)
    assert(clips[0].sourceId && clips[0].sourceId === clips[1].sourceId)
    assert(clips.every((x) => !x.hasVideo && x.frames.length === 27))
    assert.deepEqual(
      clips.map((c) => c.tags.map((t) => t.time)),
      [[26], [28]],
    )
    assert(clips.every((x) => x.report.usableFrames > 0))
    for (const clip of clips) {
      await page.locator('.cliprow').getByText(clip.name, { exact: true }).click()
      await page.getByText('骨架回放 · 未保存原片').waitFor()
      assert((await page.locator('.quality').innerText()).includes(clip.report.usableFrames + ' / 27 張'))
      await click('紀錄庫')
    }
    await click('球員分級')
    await page.getByText('本人 2 拍', { exact: true }).waitFor()
    console.log(
      'Reopened clips',
      clips.map((x) => [x.start, x.end, x.report.usableFrames, x.tags.length]),
    )
    // Reopen the on-disk export through the real file input, not the in-memory Blob.
    await click('分析室')
    await label('選擇影片').setInputFiles(reel)
    await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2)
    const media = await page.locator('video').evaluate(async (v) => {
      await v.play()
      const stream = v.captureStream()
      const audio = stream.getAudioTracks().length
      stream.getTracks().forEach((track) => track.stop())
      v.pause()
      return { duration: v.duration, width: v.videoWidth, height: v.videoHeight, audio }
    })
    assert(Math.abs(media.duration - 4.4) <= 0.35)
    assert.deepEqual([media.width, media.height, media.audio], [960, 540, 0])
    await seek(3.2)
    console.log('Reopened exported reel', media)
    if (nativeDownloads) assert.equal((await nativeDownloads.jsonValue()).length, 2)
    console.log('Offline scan, split, merge, export, cancellation, batch and linked evidence passed')
  },
)
