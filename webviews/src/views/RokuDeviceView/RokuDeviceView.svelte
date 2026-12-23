<!-- svelte-ignore a11y-click-events-have-key-events -->
<script lang="ts">
    import { intermediary } from '../../ExtensionIntermediary';
    import ConnectToDeviceButton from '../../shared/ConnectToDeviceButton.svelte';
    import { ViewProviderId } from '../../../../src/viewProviders/ViewProviderId';
    import { ViewProviderEvent } from '../../../../src/viewProviders/ViewProviderEvent';
    import { ViewProviderCommand } from '../../../../src/viewProviders/ViewProviderCommand';
    import type { AppUIResponseChild, AppUIResponse } from 'roku-test-automation';
    import { utils as rtaUtils } from 'roku-test-automation/dist/utils';
    import { VscodeCommand } from '../../../../src/commands/VscodeCommand';
    import { utils } from '../../utils';
    import RceStreamView from '../../shared/RceStreamView.svelte';

    window.vscode = acquireVsCodeApi();

    let deviceAvailable = false;
    intermediary.observeEvent(ViewProviderEvent.onDeviceAvailabilityChange, (message) => {
        deviceAvailable = message.context.deviceAvailable;
        requestScreenshot();
    });

    //where frames come from: the Roku's screenshot API, or an HDMI capture device or custom input through ffmpeg
    type CaptureStatus =
        { state: 'stopped' } |
        { state: 'starting'; deviceName: string } |
        { state: 'running'; deviceName: string; ffmpegVersion?: string; mode?: string } |
        { state: 'error'; errorKind: 'ffmpegNotFound' | 'noDeviceSelected' | 'noInputConfigured' | 'invalidMode' | 'deviceFailed'; message: string; deviceName?: string };
    let screenshotSource: 'roku' | 'captureDevice' | 'ffmpeg' = 'roku';
    let captureDeviceName = '';
    let captureStatus: CaptureStatus = { state: 'stopped' };
    $: isCaptureSource = screenshotSource !== 'roku';
    //a capture device doesn't need RTA/a sideloaded channel, so it can show a picture even when no
    //Roku is connected
    $: canShowScreenshots = deviceAvailable || isCaptureSource;

    intermediary.observeEvent(ViewProviderEvent.onScreenshotSourceChanged, (message) => {
        const previousSource = screenshotSource;
        screenshotSource = message.context.source;
        captureDeviceName = message.context.deviceName;
        captureStatus = message.context.status;
        if (previousSource !== screenshotSource) {
            //don't leave the previous source's last frame (or its stats) on screen
            clearScreenshot();
            resetFrameStats();
        }
        if (captureStatus.state !== 'error' && (enableScreenshotCaptureAutoRefresh || !screenshotUrl)) {
            requestScreenshot();
        }
    });

    function runScreenshotSourceAction(action: 'selectSource' | 'retry' | 'installFfmpeg' | 'locateFfmpeg' | 'useRoku' | 'configureCapture') {
        void intermediary.sendCommand(ViewProviderCommand.runScreenshotSourceAction, { action: action });
    }

    //rolling frame-rate and latency stats for the capture badge. latency = time from the frame
    //arriving from ffmpeg in the extension host to the image being decoded and shown here (it can't
    //include the time the capture hardware and ffmpeg themselves take)
    let frameTimes: number[] = [];
    let framesPerSecond = 0;
    let frameLatencyMs = 0;
    let pendingFrameCapturedAt: number | undefined;

    function resetFrameStats() {
        frameTimes = [];
        framesPerSecond = 0;
        frameLatencyMs = 0;
        pendingFrameCapturedAt = undefined;
    }

    function onScreenshotLoaded() {
        const now = Date.now();
        frameTimes.push(now);
        while (frameTimes.length && now - frameTimes[0] > 1000) {
            frameTimes.shift();
        }
        framesPerSecond = frameTimes.length;
        if (pendingFrameCapturedAt) {
            const latency = Math.max(0, now - pendingFrameCapturedAt);
            //smooth so the number is readable rather than jittering every frame
            frameLatencyMs = frameLatencyMs ? Math.round(frameLatencyMs * 0.8 + latency * 0.2) : latency;
            pendingFrameCapturedAt = undefined;
        }
    }

    function clearScreenshot() {
        if (screenshotUrl) {
            URL.revokeObjectURL(screenshotUrl);
        }
        screenshotUrl = '';
        currentScreenshot = undefined;
    }

    //Roku Cloud Emulator video stream mode: entered when the extension host negotiates a Janus
    //session and posts its offer here; replaces the screenshot view until Stop is clicked. The
    //stream itself (peer connection, header, error banner) lives in the shared RceStreamView
    //component - this view only tracks whether stream mode is active so it can route between the
    //stream and the screenshot/setup views.
    let rceStreamActive = false;

    intermediary.observeEvent(ViewProviderEvent.onRceStreamConnecting, () => {
        rceStreamActive = true;
    });

    intermediary.observeEvent(ViewProviderEvent.onRceStreamError, () => {
        //an early failure (before onRceStreamConnecting reached this webview instance) still enters
        //stream mode so RceStreamView has somewhere to show the error
        rceStreamActive = true;
    });

    function onRceStreamStopped() {
        rceStreamActive = false;
        if (enableScreenshotCaptureAutoRefresh) {
            requestScreenshot();
        }
    }

    let shouldRepositionNodeInfo = false;

    let screenshotUrl = '';

    let isInspectingNodes = false;
    $:{
        intermediary.setVscodeContext('brightscript.rokuDeviceView.isInspectingNodes', isInspectingNodes, ViewProviderId.sceneGraphInspectorView);
    }

    let enableScreenshotCaptureAutoRefresh = utils.getStorageBooleanValue('enableScreenshotCaptureAutoRefresh', true);
    $:{
        intermediary.setVscodeContext('brightscript.rokuDeviceView.enableScreenshotCaptureAutoRefresh', enableScreenshotCaptureAutoRefresh);
        utils.setStorageValue('enableScreenshotCaptureAutoRefresh', enableScreenshotCaptureAutoRefresh);
    }

    // We can't observe the image height directly so we observe the surrounding div instead
    let screenshotContainerWidth = 0;
    let screenshotContainerHeight = 0;
    $: {
        const screenshot = document.getElementById('screenshot');

        // Need 2nd and 3rd conditions to trigger it to update
        if (screenshot && screenshotContainerWidth && screenshotContainerHeight) {
            imageWidth = screenshot.clientWidth;
            imageHeight = screenshot.clientHeight;
        }
    }

    let imageWidth = 0;
    let imageHeight = 0;


    let imageSizeAdjust = 1;
    $: {
        if (imageWidth) {
            imageSizeAdjust = imageWidth / 1920;
        }
    }

    let mouseIsOverView = false;
    let lastFocusedNodeKeyPath: string;
    let focusedNode: AppUIResponseChild | null;
    let currentPositionMatches: AppUIResponseChild[] = [];
    let currentPositionMatchesIndex = 0;

    $: {
        if (mouseIsOverView && isInspectingNodes) {
            if (focusedNode && lastFocusedNodeKeyPath !== focusedNode.keyPath) {
                lastFocusedNodeKeyPath = focusedNode.keyPath;
                sendOnNodeFocusedEvent(focusedNode);
            }
        }
    }

    function sendOnNodeFocusedEvent(node: AppUIResponseChild, shouldOpen = false) {
        if (!shouldOpen) {
            node = {
                // Optimization since we only need the keyPath for linking with the sceneGraphInspectorView unless we are opening that node
                base: node.base,
                keyPath: node.keyPath
            } as any;
        }

        const message = intermediary.createEventMessage(ViewProviderEvent.onNodeFocused, {
            node: node,
            shouldOpen: shouldOpen
        });
        intermediary.sendMessageToWebviews(ViewProviderId.sceneGraphInspectorView, message);
    }

    intermediary.observeEvent(ViewProviderEvent.onNodeFocused, (message) => {
        currentPositionMatches = [];
        focusedNode = message.context.node;
    });

    intermediary.observeEvent(ViewProviderEvent.onStoredAppUIUpdated, async (message) => {
        lastAppUiResponse = await intermediary.getStoredAppUI();
    });

    let nodeSelectionCursorLeft = 0;
    let nodeSelectionCursorTop = 0;

    let nodeTop: number;
    $: {
        nodeTop = focusedNode?.sceneRect.y * imageSizeAdjust;
    }

    let nodeLeft: number;
    $: {
        nodeLeft = focusedNode?.sceneRect.x * imageSizeAdjust;
    }

    let nodeWidth: number;
    $: {
        nodeWidth = focusedNode?.sceneRect.width * imageSizeAdjust;
    }

    let nodeHeight: number;
    $: {
        nodeHeight = focusedNode?.sceneRect.height * imageSizeAdjust;
    }

    let lastFindNodesAtLocationCoordinates;

    let lastAppUiResponse: AppUIResponse;

    function getOffset(obj){
        let left = obj.offsetLeft;
        let top = obj.offsetTop;

        while (obj = obj.offsetParent) {
            left += obj.offsetLeft;
            top += obj.offsetTop;
        }

        return {left, top};
    }

    async function onImageMouseMove(event) {
        if (!isInspectingNodes || !lastAppUiResponse) {
            return;
        }

        const offset = getOffset(this);
        const imageX = event.x - offset.left;
        const imageY = event.y - offset.top;

        // If we are in the bottom half of the image we want to reposition the node info to the top
        shouldRepositionNodeInfo = imageY > imageHeight / 2;

        nodeSelectionCursorLeft = imageX;
        nodeSelectionCursorTop = imageY;

        const x = Math.round(imageX / imageWidth * 1920);
        const y = Math.round(imageY / imageHeight * 1080);

        if (lastFindNodesAtLocationCoordinates && lastFindNodesAtLocationCoordinates.x === x && lastFindNodesAtLocationCoordinates.y === y) {
            return;
        }

        lastFindNodesAtLocationCoordinates = {
            x: x,
            y: y
        };
        // console.log(lastAppUiResponse);
        // console.log('findNodesAtLocation', x, y);

        const {matches} = await rtaUtils.findNodesAtLocation({appUIResponse: lastAppUiResponse, x: x, y: y});
        // console.log('matches', matches);

        currentPositionMatches = matches;

        currentPositionMatchesIndex = 0;

        focusedNode = currentPositionMatches[currentPositionMatchesIndex];
    }

    function onMouseEnter() {
        mouseIsOverView = true;
    }

    function onMouseLeave() {
        mouseIsOverView = false;
    }

    function onMouseDown() {
        // We want to send one last event that will also trigger the node
        if(isInspectingNodes && focusedNode) {
            sendOnNodeFocusedEvent(focusedNode, true);
        }

        isInspectingNodes = false;
    }

    let currentScreenshot: Blob;

    intermediary.observeEvent(ViewProviderEvent.onVscodeCommandReceived, async (message) => {
        const name = message.context.commandName;
        if (name === VscodeCommand.rokuDeviceViewEnableNodeInspector) {
            isInspectingNodes = true;

            if (!enableScreenshotCaptureAutoRefresh) {

                // We only need to request screenshot if we are not already capturing
                await requestScreenshot();
            }
        } else if (name === VscodeCommand.rokuDeviceViewDisableNodeInspector) {
            isInspectingNodes = false;
        } else if (name === VscodeCommand.rokuDeviceViewPauseScreenshotCapture) {
            enableScreenshotCaptureAutoRefresh = false;
        } else if (name === VscodeCommand.rokuDeviceViewResumeScreenshotCapture) {
            enableScreenshotCaptureAutoRefresh = true;
            await requestScreenshot();
        } else if (name === VscodeCommand.rokuDeviceViewRefreshScreenshot) {
            await requestScreenshot();
        } else if (name === VscodeCommand.rokuDeviceViewCopyScreenshot) {
            if(!currentScreenshot) {
                await requestScreenshot();
            }

            if (!currentScreenshot) {
                return;
            }
            //the clipboard API only accepts PNG images, and capture frames are JPEG
            const pngScreenshot = await toPngBlob(currentScreenshot);

            // Need time for the DOM to become focused before clipboard seems to work
            setTimeout(async () => {
                const clipboardItem = new ClipboardItem({
                    'image/png': pngScreenshot
                });
                await navigator.clipboard.write([clipboardItem]);
            }, 100);
        }
    });

    async function toPngBlob(blob: Blob): Promise<Blob> {
        if (blob.type === 'image/png') {
            return blob;
        }
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        bitmap.close();
        return new Promise((resolve, reject) => {
            canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('Failed to convert screenshot to png'))), 'image/png');
        });
    }

    //the node inspector needs the app UI tree alongside the picture. For the Roku screenshot API a
    //refresh per screenshot is fine (about one per second), but a capture device delivers up to 60
    //frames a second, and requesting the whole app UI from the device that often would swamp it, so
    //capture mode refreshes it in the background at most once a second without holding up frames
    let appUIRequestInFlight = false;
    let lastAppUIRequestAt = 0;
    async function refreshAppUIInBackground() {
        if (appUIRequestInFlight || Date.now() - lastAppUIRequestAt < 1000) {
            return;
        }
        appUIRequestInFlight = true;
        lastAppUIRequestAt = Date.now();
        try {
            lastAppUiResponse = await intermediary.getAppUI();
        } catch (e) {
            console.error('Error requesting app UI', e);
        } finally {
            appUIRequestInFlight = false;
        }
    }

    let currentlyCapturingScreenshot = false;
    let screenshotRetryTimer: ReturnType<typeof setTimeout> | undefined;

    function scheduleScreenshotRetry(delayMs: number) {
        clearTimeout(screenshotRetryTimer);
        screenshotRetryTimer = setTimeout(() => {
            screenshotRetryTimer = undefined;
            requestScreenshot();
        }, delayMs);
    }

    async function requestScreenshot() {
        //computed here rather than read from the reactive isCaptureSource/canShowScreenshots: this gets
        //called from event handlers that just changed what those depend on, before svelte updates them
        const isCaptureRequest = screenshotSource !== 'roku';
        if (!(deviceAvailable || isCaptureRequest) || currentlyCapturingScreenshot || rceStreamActive) {
            return;
        }
        //a capture error needs the user (or a settings change) to fix it; the status event restarts
        //the loop, so don't hammer the extension with requests that will fail the same way
        if (isCaptureRequest && captureStatus.state === 'error') {
            return;
        }
        clearTimeout(screenshotRetryTimer);
        screenshotRetryTimer = undefined;

        const requestedSource = screenshotSource;
        try {
            currentlyCapturingScreenshot = true;
            const response = await intermediary.sendCommand(ViewProviderCommand.getScreenshot);
            currentlyCapturingScreenshot = false;

            //the source was switched while this request was in flight; drop the stale frame
            if (requestedSource !== screenshotSource) {
                requestScreenshot();
                return;
            }

            if (response.success) {
                if (isInspectingNodes) {
                    if (isCaptureRequest) {
                        void refreshAppUIInBackground();
                    } else {
                        lastAppUiResponse = await intermediary.getAppUI();
                    }
                }

                currentScreenshot = new Blob(
                    [new Uint8Array(response.arrayBuffer)],
                    { type: response.mimeType ?? 'image/png' }
                );
                pendingFrameCapturedAt = response.capturedAt;
                const newScreenshotUrl = URL.createObjectURL(currentScreenshot);
                URL.revokeObjectURL(screenshotUrl);
                screenshotUrl = newScreenshotUrl;

                //ask for the next frame right away, while this one decodes: the extension holds the
                //request until a newer frame exists, so this never re-sends a frame or builds a queue
                if (enableScreenshotCaptureAutoRefresh) {
                    requestScreenshot();
                }
            } else if (response.errorKind === 'timeout') {
                //no new frame yet (the picture is static, or the device is still starting): ask again
                scheduleScreenshotRetry(0);
            } else if (isCaptureRequest && ['ffmpegNotFound', 'noDeviceSelected', 'noInputConfigured', 'invalidMode', 'deviceFailed'].includes(response.errorKind)) {
                //the status event carrying this error drives the banner; wait for the user to act
            } else {
                scheduleScreenshotRetry(isCaptureRequest ? 500 : 200);
            }
        } catch(e) {
            currentlyCapturingScreenshot = false;
            console.error('Error requesting screenshot', e);
            scheduleScreenshotRetry(isCaptureRequest ? 500 : 200);
        }
    }

    function onKeydown(event) {
        const key = event.key;
        switch (key) {
            case 'ArrowUp':
            case 'ArrowLeft':
                if (currentPositionMatches) {
                    if (currentPositionMatchesIndex > 0) {
                        currentPositionMatchesIndex--;
                        focusedNode = currentPositionMatches[currentPositionMatchesIndex];
                    }

                    event.preventDefault();
                }
                break;
            case 'ArrowDown':
            case 'ArrowRight':
                if (currentPositionMatches) {
                    if (currentPositionMatchesIndex < currentPositionMatches.length - 1) {
                        currentPositionMatchesIndex++;
                        focusedNode = currentPositionMatches[currentPositionMatchesIndex];
                    }

                    event.preventDefault();
                }
                break;
            case 'Escape':
                isInspectingNodes = false;
                break;
        }
    }

    // Required by any view so we can know that the view is ready to receive messages
    intermediary.sendViewReady();
</script>

<style>
    #container {
        width: 100%;
        height: 100%;
        display: flex;
        flex-direction: column;
    }

    /* reserves exactly the space left over in the column for the screenshot/connect box, top-docked
       like RceStreamView's stage so any leftover space lands below it; container-type: size feeds
       the cq calc below */
    .screenshotStage {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: flex-start;
        container-type: size;
    }

    #screenshotContainer {
        --overlayStrokeSize: 3px;
        --overlayColor: orange;
        position: relative;
        aspect-ratio: 16 / 9;
        /* the largest 16:9 box that fits the stage's height, capped at its width */
        width: min(100%, calc(100cqh * 16 / 9));
        background-color: black;
        overflow: hidden;
    }

    #screenshot {
        width: 100%;
        height: 100%;
        object-fit: contain;
        display: block;
    }

    .screenshotPlaceholder {
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
        text-align: center;
        padding: 10px;
    }

    .connectDeviceBox {
        aspect-ratio: 16 / 9;
        /* the largest 16:9 box that fits the stage's height minus the button row and capture hint below it */
        width: min(100%, calc((100cqh - 64px) * 16 / 9));
        background-color: black;
    }

    .captureHint {
        text-align: center;
        font-size: 0.9em;
        opacity: 0.8;
        padding: 0 10px;
    }

    .captureErrorBanner {
        color: var(--vscode-debugConsole-errorForeground);
        padding: 8px 10px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
    }

    .captureErrorMessage {
        flex: 1 1 200px;
    }

    .captureErrorActions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
    }

    #screenshotContainer .captureBadge {
        top: 6px;
        left: 6px;
        padding: 2px 6px;
        border-radius: 3px;
        background-color: #000000AA;
        color: #FFFFFF;
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        display: flex;
        align-items: center;
        gap: 5px;
        pointer-events: none;
        opacity: 0;
        transition: opacity 150ms;
    }

    /* stay out of the way of the picture until the user is looking at it, but always show a
       reconnect in progress */
    #screenshotContainer:hover .captureBadge,
    #screenshotContainer .captureBadge.captureBadgeReconnecting {
        opacity: 1;
    }

    .liveDot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background-color: #E5484D;
    }

    .connectDeviceButtonRow {
        display: flex;
        justify-content: center;
        padding: 8px 10px;
    }

    .isInspectingNodes {
        cursor: crosshair;
    }

    #screenshotContainer div {
        position: absolute;
    }

    #nodeInfo {
        right: 0;
        bottom: 0;
        position: absolute;
        background-color: #00000055;
        padding: 10px;
        text-align: right;
        color: #FFFFFF;
    }

    #nodeInfo.reposition {
        bottom: auto;
        top: 0;
    }

    #nodeInfo b {
        color: #AAAAAA;
    }

    #nodeOutline {
        outline: var(--overlayStrokeSize) var(--overlayColor) solid;
        box-shadow: 2px 2px black;
    }

    .isInspectingNodes #nodeSelectionCursor {
        position: absolute;
        width: 6px;
        height: 6px;
        background-color: black;
        margin-left: -3px;
        margin-top: -3px;
    }

    .note {
        font-size: 9px;
    }

    .hide {
        display: none;
    }
</style>

<svelte:window on:keydown={onKeydown} />
<div id="container" on:mouseenter="{onMouseEnter}" on:mouseleave="{onMouseLeave}">
    <RceStreamView showCloseButton={true} on:stopped={onRceStreamStopped} />
    {#if rceStreamActive}
        <!-- RceStreamView above renders the stream; nothing else shows in stream mode -->
    {:else if canShowScreenshots}
    {#if isCaptureSource && captureStatus.state === 'error'}
        <div class="captureErrorBanner" role="alert">
            <span class="captureErrorMessage">{captureStatus.message}</span>
            <div class="captureErrorActions">
                {#if captureStatus.errorKind === 'ffmpegNotFound'}
                    <vscode-button appearance="primary" on:click={() => runScreenshotSourceAction('installFfmpeg')}>Install ffmpeg</vscode-button>
                    <vscode-button appearance="secondary" on:click={() => runScreenshotSourceAction('locateFfmpeg')}>Locate ffmpeg...</vscode-button>
                {:else if captureStatus.errorKind === 'noInputConfigured'}
                    <vscode-button appearance="primary" on:click={() => runScreenshotSourceAction('selectSource')}>Select Video Source</vscode-button>
                {:else if captureStatus.errorKind === 'invalidMode'}
                    <vscode-button appearance="primary" on:click={() => runScreenshotSourceAction('configureCapture')}>Capture Options</vscode-button>
                {:else if captureStatus.errorKind === 'noDeviceSelected'}
                    <vscode-button appearance="primary" on:click={() => runScreenshotSourceAction('selectSource')}>Select Capture Device</vscode-button>
                {:else}
                    <vscode-button appearance="primary" on:click={() => runScreenshotSourceAction('retry')}>Retry</vscode-button>
                    <vscode-button appearance="secondary" on:click={() => runScreenshotSourceAction('selectSource')}>Change Source</vscode-button>
                    <vscode-button appearance="secondary" on:click={() => runScreenshotSourceAction('configureCapture')}>Capture Options</vscode-button>
                {/if}
                {#if deviceAvailable}
                    <vscode-button appearance="secondary" on:click={() => runScreenshotSourceAction('useRoku')}>Use Roku Screenshots</vscode-button>
                {/if}
            </div>
        </div>
    {/if}
    <div class="screenshotStage">
        <div
            id="screenshotContainer"
            class:isInspectingNodes="{isInspectingNodes}"
            bind:clientWidth={screenshotContainerWidth}
            bind:clientHeight={screenshotContainerHeight}
            on:mousemove={onImageMouseMove}
            on:mousedown={onMouseDown}
            data-vscode-context={'{"preventDefaultContextMenuItems": true}'}>

            <div class:hide={!mouseIsOverView} id="nodeSelectionCursor" style="left: {nodeSelectionCursorLeft}px; top: {nodeSelectionCursorTop}px;"></div>
            <div class:hide={!focusedNode} id="nodeOutline" style="left: {nodeLeft}px; top: {nodeTop}px; width: {nodeWidth}px; height: {nodeHeight}px"></div>

            <!-- only show image if we have a url to avoid showing as broken image -->
            {#if screenshotUrl}
                <img
                    id="screenshot"
                    alt={isCaptureSource ? 'Live video through ffmpeg' : 'Screenshot from Roku device'}
                    src="{screenshotUrl}"
                    on:load={onScreenshotLoaded} />
            {:else}
                <div class="screenshotPlaceholder">
                    {#if isCaptureSource && captureStatus.state === 'error'}
                        No video
                    {:else if isCaptureSource}
                        Starting {captureDeviceName || 'capture device'}...
                    {:else}
                        Waiting for a screenshot
                    {/if}
                </div>
            {/if}

            {#if isCaptureSource && screenshotUrl && captureStatus.state !== 'error'}
                <div
                    class="captureBadge"
                    class:captureBadgeReconnecting={captureStatus.state === 'starting'}>
                    {#if captureStatus.state === 'starting'}
                        Reconnecting...
                    {:else if !enableScreenshotCaptureAutoRefresh}
                        Paused
                    {:else}
                        <span class="liveDot"></span>{framesPerSecond} fps · {frameLatencyMs} ms{captureStatus.state === 'running' && captureStatus.mode ? ` · ${captureStatus.mode}` : ''}
                    {/if}
                </div>
            {/if}

        </div>
    </div>
    {:else}
        <div class="screenshotStage">
            <div class="connectDeviceBox"></div>
            <div class="connectDeviceButtonRow">
                <ConnectToDeviceButton showCaption={false} />
            </div>
            <div class="captureHint">
                Have an HDMI capture device or a cloud emulator?
                <vscode-link href="#" on:click|preventDefault={() => runScreenshotSourceAction('selectSource')}>Choose a video source</vscode-link>
            </div>
        </div>
    {/if}
</div>

{#if focusedNode && !rceStreamActive}
    <div id="nodeInfo" class:reposition={shouldRepositionNodeInfo}>
        {#if currentPositionMatches.length}
            {currentPositionMatchesIndex + 1} of {currentPositionMatches.length} <span class="note">(use arrow keys to see others)</span><br>
        {/if}
        {#if focusedNode.keyPath}
            {focusedNode.keyPath}<br>
        {/if}
        <b>subtype:</b> {focusedNode.subtype},
        {#if focusedNode.id}<b>id:</b> {focusedNode.id}{/if}
        <b>x:</b> {focusedNode.sceneRect.x},
        <b>y:</b> {focusedNode.sceneRect.y},
        <b>width:</b> {focusedNode.sceneRect.width},
        <b>height:</b> {focusedNode.sceneRect.height}
    </div>
{/if}
