import SwiftUI

extension View {
    /// The screenshot prompt over this view, and the report sheet it opens.
    func bugReporting(_ reporter: BugReporter) -> some View {
        modifier(BugReporting(reporter: reporter))
    }
}

private struct BugReporting: ViewModifier {
    @Bindable var reporter: BugReporter

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .top) {
                if reporter.prompt != nil {
                    ReportPrompt(onReport: reporter.openReport, onClose: reporter.dismissPrompt)
                        .padding(.horizontal, 16)
                        .padding(.top, 6)
                        .transition(.move(edge: .top).combined(with: .opacity))
                }
            }
            .animation(.easeOut(duration: 0.2), value: reporter.prompt?.id)
            .sheet(item: $reporter.draft, onDismiss: reporter.cancel) { capture in
                ReportSheet(reporter: reporter, capture: capture)
            }
    }
}

/// The banner after a screenshot: floating-on-map rule (opaque field fill,
/// field-edge border), with the overlay shadow since it sits above everything.
private struct ReportPrompt: View {
    let onReport: () -> Void
    let onClose: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 1) {
                Text("Something wrong?")
                    .font(.hanken(15, .semibold))
                    .foregroundStyle(Palette.ink)
                Text("Report a problem with this screen")
                    .font(.hanken(13, .medium))
                    .foregroundStyle(Palette.meta)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            Button(action: onReport) {
                Text("Report")
                    .font(.hanken(14, .bold))
                    .foregroundStyle(Palette.paperInk)
                    .padding(.horizontal, 14)
                    .frame(height: 34)
                    .background(Palette.paper, in: RoundedRectangle(cornerRadius: 9))
            }
            .buttonStyle(PressableStyle())

            Button(action: onClose) {
                Image(systemName: "xmark")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Palette.fieldInk)
                    .frame(width: 30, height: 34)
                    .contentShape(Rectangle())
            }
            .buttonStyle(PressableStyle())
            .accessibilityLabel("Not now")
        }
        .padding(.leading, 14)
        .padding(.trailing, 6)
        .padding(.vertical, 8)
        .background(Palette.field, in: RoundedRectangle(cornerRadius: 13))
        .overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(Palette.fieldEdge, lineWidth: 1))
        .shadow(color: Palette.overlayShadow.opacity(0.5), radius: 16, y: 6)
    }
}

private struct ReportSheet: View {
    @Bindable var reporter: BugReporter
    let capture: BugReporter.Capture
    @FocusState private var noteFocused: Bool

    var body: some View {
        VStack(spacing: 0) {
            header
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    noteField
                    if let image = capture.image { screenshot(image) }
                    details
                }
                .padding(.horizontal, 16)
                .padding(.top, 4)
                .padding(.bottom, 24)
            }
            .scrollDismissesKeyboard(.interactively)
            footer
        }
        .background(Palette.card)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(Palette.card)
        .interactiveDismissDisabled(reporter.sendState == .sending)
        .onAppear { noteFocused = true }
    }

    private var header: some View {
        HStack {
            Button("Cancel", action: reporter.cancel)
                .font(.hanken(15, .medium))
                .foregroundStyle(Palette.meta)
                .disabled(reporter.sendState == .sending)
            Spacer()
            Text("Report a problem")
                .font(.hanken(16, .bold))
                .foregroundStyle(Palette.ink)
            Spacer()
            // balances Cancel so the title stays centred
            Text("Cancel").font(.hanken(15, .medium)).hidden()
        }
        .padding(.horizontal, 16)
        .padding(.top, 18)
        .padding(.bottom, 14)
    }

    private var noteField: some View {
        ZStack(alignment: .topLeading) {
            if reporter.note.isEmpty {
                Text("What went wrong? What did you expect to see?")
                    .font(.hanken(16, .medium))
                    .foregroundStyle(Palette.fieldInk)
                    .padding(.horizontal, 13)
                    .padding(.vertical, 12)
                    .allowsHitTesting(false)
            }
            TextEditor(text: $reporter.note)
                .font(.hanken(16, .medium))
                .foregroundStyle(Palette.ink)
                .tint(Palette.make)
                .scrollContentBackground(.hidden)
                .focused($noteFocused)
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
        }
        .frame(minHeight: 120)
        .background(Palette.field, in: RoundedRectangle(cornerRadius: 11))
        .overlay(RoundedRectangle(cornerRadius: 11).strokeBorder(Palette.fieldEdge, lineWidth: 1))
    }

    private func screenshot(_ image: UIImage) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(uiImage: image)
                .resizable()
                .aspectRatio(contentMode: .fit)
                .frame(height: 200)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.stroke, lineWidth: 1))
                .opacity(reporter.includeScreenshot ? 1 : 0.35)
                .accessibilityLabel("Screenshot")
            VStack(alignment: .leading, spacing: 6) {
                Toggle(isOn: $reporter.includeScreenshot) {
                    Text("Attach screenshot")
                        .font(.hanken(15, .semibold))
                        .foregroundStyle(Palette.ink)
                }
                .tint(Palette.make)
                Text("The screen as it was when you took it, map included.")
                    .font(.hanken(13, .medium))
                    .foregroundStyle(Palette.meta)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var details: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text("SENT WITH IT")
                .font(.hanken(11.5, .bold))
                .tracking(0.6)
                .foregroundStyle(Palette.faint)
            ForEach(capture.context.summary, id: \.self) { line in
                Text(line)
                    .font(.hanken(13, .medium))
                    .foregroundStyle(Palette.meta)
            }
            Button("Don't suggest reports on screenshots", action: reporter.turnOff)
                .font(.hanken(13, .semibold))
                .foregroundStyle(Palette.fieldInk)
                .padding(.top, 10)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var footer: some View {
        VStack(spacing: 8) {
            if case let .failed(message) = reporter.sendState {
                Text(message)
                    .font(.hanken(13, .semibold))
                    .foregroundStyle(Palette.miss)
            }
            Button {
                noteFocused = false
                Task { await reporter.send() }
            } label: {
                ZStack {
                    switch reporter.sendState {
                    case .sending: ProgressView().tint(Palette.paperInk)
                    case .sent: Text("Sent. Thank you!")
                    default: Text("Send report")
                    }
                }
                .font(.hanken(16, .bold))
                .foregroundStyle(Palette.paperInk)
                .frame(maxWidth: .infinity, minHeight: 48)
                .background(Palette.paper, in: RoundedRectangle(cornerRadius: 12))
                .opacity(reporter.canSend || reporter.sendState != .editing ? 1 : 0.4)
            }
            .buttonStyle(PressableStyle())
            .disabled(!reporter.canSend)
        }
        .padding(.horizontal, 16)
        .padding(.top, 10)
        .padding(.bottom, 12)
        .background(Palette.card)
        .overlay(alignment: .top) { Rectangle().fill(Palette.stroke).frame(height: 1) }
    }
}
