const fs = require('fs')
const os = require('os')
const path = require('path')
const WdioMochawesomeReporter = require('../src/index').default

describe('Reporter Tests', () => {
    const runner = {
        sanitizedCapabilities: 'chrome',
        sessionId: '123456'
    }
    let reporter

    beforeEach(() => {
        reporter = new WdioMochawesomeReporter({
            logFile: 'log.txt'
        })
        reporter.onRunnerStart(runner)
    })

    it('onRunnerStart', () => {
        expect(reporter.results).toMatchObject({
            stats: expect.anything(),
            results: expect.anything()
        })
        expect(reporter.sanitizedCaps).toBe(runner.sanitizedCapabilities)
        expect(reporter.sessionId).toBe(runner.sessionId)
    })

    it('onSuiteStart', () => {
        const suite = { title: 'sample suite' }

        reporter.onSuiteStart(suite)
        expect(reporter.results.stats.suites).toBe(1)
        expect(reporter.currSuite.title).toBe(`${suite.title} (${runner.sanitizedCapabilities})`)
    })

    it('onTestStart', () => {
        const suite = { title: 'sample suite', uuid: '1234' }
        const test = { title: 'this is a test', uuid: '9876' }

        reporter.onSuiteStart(suite)
        reporter.onTestStart(test)
        expect(reporter.currTest.title).toBe(test.title)
        expect(reporter.currTest.context[0]).toMatchObject({ title: 'Session Id', value: runner.sessionId })
    })

    it('onTestSkipped', () => {
        const suite = { title: 'sample suite', uuid: '1234' }
        const test = { title: 'this is a test', uuid: '9876' }

        reporter.onSuiteStart(suite)
        reporter.onTestStart(test)
        expect(reporter.currTest.title).toBe(test.title)
        expect(reporter.currTest.context[0]).toMatchObject({ title: 'Session Id', value: runner.sessionId })
    })

    it('onAfterCommand', () => {
        const suite = { title: 'sample suite', uuid: '1234' }
        const test = { title: 'this is a test', uuid: '9876' }
        const command = { endpoint: '/session/123456/screenshot/', result: { value: 'abcdefg' } }
        reporter.onSuiteStart(suite)
        reporter.onTestStart(test)

        reporter.onAfterCommand(command)
        expect(reporter.currTest.context[0]).toMatchObject({ title: 'Session Id', value: runner.sessionId })
        expect(reporter.currTest.context[1]).toMatchObject({ title: 'Screenshot', value: 'data:image/jpeg;base64,abcdefg' })
    })

    it('onTestEnd', () => {
        const suite = { title: 'sample suite', uuid: '1234' }
        const test = { title: 'this is a test', uuid: '9876', _duration: '123', state: 'passed' }
        reporter.onSuiteStart(suite)
        reporter.onTestStart(test)

        reporter.onTestEnd(test)
        expect(reporter.currTest.duration).toBe(test._duration)
        expect(reporter.currTest.pass).toBe(true)
        expect(reporter.currSuite.tests.length).toBe(1)
        expect(reporter.results.stats.tests).toBe(1)
    })

    it('onTestEnd - skipped', () => {
        const suite = { title: 'sample suite', uuid: '1234' }
        const test = { title: 'this is a test', uuid: '9876', _duration: '123', state: 'skipped' }
        reporter.onSuiteStart(suite)
        reporter.onTestStart(test)

        reporter.onTestEnd(test)
        expect(reporter.currTest.duration).toBe(test._duration)
        expect(reporter.currTest.pending).toBe(true)
        expect(reporter.currSuite.tests.length).toBe(1)
        expect(reporter.results.stats.tests).toBe(1)
    })

    it('onSuiteEnd', () => {
        const suite = { title: 'sample suite', uuid: '1234', duration: '897' }
        const test = { title: 'this is a test', uuid: '9876', _duration: '123', state: 'passed' }
        reporter.onSuiteStart(suite)
        reporter.onTestStart(test)
        reporter.onTestEnd(test)

        reporter.onSuiteEnd(suite)

        expect(reporter.currSuite.duration).toBe(suite.duration)
        expect(reporter.results.stats.suites).toBe(1)
        expect(reporter.results.results[0].suites.length).toBe(1)
    })

    describe('tests skipped by a failed hook', () => {
        const file = '/specs/sample.spec.js'
        const hook = { title: '"before each" hook', error: { message: 'boom', stack: 'boom' } }
        const titles = () => reporter.currSuite.tests.map(({ title, state }) => `${title}: ${state}`)

        beforeEach(() => {
            reporter.write = jest.fn()
            reporter.onSuiteStart({ title: 'sample suite', file: undefined })
            reporter.currSuite.file = file
            WdioMochawesomeReporter.testCache = {
                [file]: [{ title: 'one', state: 'none' }, { title: 'two', state: 'none' }]
            }
        })

        afterEach(() => WdioMochawesomeReporter.clearTestCache())

        it('adds the tests that the framework did not report', () => {
            reporter.onHookStart(hook)
            reporter.onHookEnd(hook)
            reporter.onRunnerEnd(runner)

            expect(titles()).toEqual(['one: skipped', 'two: skipped'])
            expect(reporter.results.stats).toMatchObject({ tests: 2, failures: 0, skipped: 2 })
        })

        it('does not add a test again that the framework reported as failed', () => {
            reporter.onHookStart(hook)
            reporter.onHookEnd(hook)
            for (const title of ['one', 'two']) {
                const test = { title, state: 'failed', error: { message: 'boom', stack: 'boom' } }
                reporter.onTestStart(test)
                reporter.onTestEnd(test)
            }
            reporter.onRunnerEnd(runner)

            expect(titles()).toEqual(['one: failed', 'two: failed'])
            expect(reporter.results.stats).toMatchObject({ tests: 2, failures: 2, skipped: 0 })
        })

        it('does not add a test of an earlier describe block again', () => {
            const spec = path.join(os.tmpdir(), `mochawesome-reporter-${process.pid}.spec.js`)
            fs.writeFileSync(spec, 'it("one", () => {})\nit("two", () => {})\n')
            WdioMochawesomeReporter.clearTestCache()

            for (const title of ['one', 'two']) {
                reporter.onSuiteStart({ title: `suite ${title}`, file: spec })
                reporter.onTestStart({ title })
                reporter.onTestEnd({ title, state: 'passed' })
            }
            reporter.onHookStart(hook)
            reporter.onHookEnd(hook)
            reporter.onRunnerEnd(runner)
            fs.unlinkSync(spec)

            expect(titles()).toEqual(['two: passed'])
            expect(reporter.results.stats).toMatchObject({ tests: 2, passes: 2, skipped: 0 })
        })

        it('adds nothing when no hook failed', () => {
            reporter.onRunnerEnd(runner)

            expect(reporter.results.stats.tests).toBe(0)
        })
    })

    it('stores the session id of each multi-remote instance', () => {
        reporter.onRunnerStart({
            isMultiRemote: true,
            capabilities: { a: { sessionId: '1' }, b: { sessionId: '2' } }
        })

        expect(reporter.sessionId).toEqual({ a: '1', b: '2' })
    })

    it('onRunnerEnd', () => {
        reporter.write = jest.fn()
        runner.end = '1234567890'
        runner.duration = '9987'

        reporter.onRunnerEnd(runner)
        expect(reporter.results.stats.end).toBe(runner.end)
        expect(reporter.results.stats.duration).toBe(runner.duration)
    })
})
