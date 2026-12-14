import { LIQUID_TZ_QUESTIONNAIRE_URL } from '../../config';
import { formatTime } from '../../utils/formatTime';
import {
  GasSpuResultCard,
  GasSpuReviewBlock,
} from '../../features/gasSpu/GasSpuResultCard';
import { OrderSpecsConfirmTable } from '../../features/orderSpecs/OrderSpecsConfirmTable';
import { OrderSpecsTextClarify } from '../OrderSpecsTextClarify';
import { EquipmentNoMatchCard } from '../EquipmentNoMatchCard';
import { GrandGasMetersPriceBlock } from '../../features/priceTkp/GrandGasMetersPriceBlock';
import { CompetitorMaskCard } from '../../features/competitors/CompetitorMaskCard';
import { CompetitorComparisonCard } from '../../features/competitors/CompetitorComparisonCard';
import { ServiceCenterPicker } from '../../features/chat/ServiceCenterPicker';
import { RagSourcesCard } from '../../features/chat/RagSourcesCard';
import {
  DeveloperContactIcon,
  DeveloperContactPanel,
} from '../DeveloperContactPanel';
import {
  isWidgetEmbedded,
  WIDGET_CONTAINER_EXTRA,
} from '../../features/chat/ChatWidgetResize';
import { AccessoriesSelector } from '../AccessoriesSelector';
import { AttachmentPdfCard } from '../../features/chat/AttachmentPdfCard';
import { LiquidTzPromptCard } from '../../features/chat/LiquidTzPromptCard';
import { LiquidVerificationConsultCard } from '../../features/chat/LiquidVerificationConsultCard';
import { EquipmentShowcase } from '../../features/equipment/EquipmentShowcase';
import { FaqCard } from '../../features/faq/FaqCard';
import { TkpPdfCard } from '../../features/priceTkp/TkpPdfCard';
import {
  CHAT_GREETING_TEASER_TEXT,
  dismissGreetingTeaser,
} from '../../features/chat/greetingTeaser';
import {
  isLiquidTzBotMessage,
  isTextOnlyBotMessage,
} from '../../features/chat/messageKinds';
import { useChatWidget, GAS_SPU_LEAVE_REQUEST, SHOW_EQUIPMENT_PRICE_DEBUG, GAZPROM_REGISTRY_HINT_TEXT, PDF_MODE_ORDER_SPECS } from '../../features/chat/useChatWidget';

export function ChatWidget() {
  const {
    chatWidgetRef,
    isOpen,
    chatWindowWidth,
    showGreetingTeaser,
    setShowGreetingTeaser,
    toggleOpen,
    chatPanelRef,
    chatWindowHeight,
    chatWindowRef,
    isOrderFileDropEnabled,
    isOrderFileDragActive,
    isDeveloperContactOpen,
    handleOrderFileDragEnter,
    handleOrderFileDragOver,
    handleOrderFileDragLeave,
    handleOrderFileDrop,
    chatHeaderRef,
    handleOpenDeveloperContact,
    chatMessagesRef,
    messages,
            awaitingEquipmentSelection,
    isEquipmentPriceActionBusy,
    handleGetPriceHint,
    syncSliderEquipment,
    isTyping,
    handleReturnToOrderSpecsConfirm,
    hintState,
    latestOrderSpecsConfirmId,
    handleOrderSpecsEdit,
    orderSpecsFlowMaxAt25Enabled,
    handleOrderSpecsFlowMaxAt25Toggle,
    qmaxHintView,
    gasSpuRef,
    handleHintSelect,
    selectedAccessoryIds,
    handleAccessoryToggle,
    handleGrandGasLeaveRequest,
    typingDetailsOpen,
    toggleTypingDetails,
    typingStage,
    chatFooterRef,
    handleDebugSkipEquipmentPriceVerify,
            showExactCostHint,
    handleExactCostHint,
    isPriceVerificationStep,
            showTkpPdfHint,
    handleTkpPdfHint,
    isFlowmeterScenario,
    handleBack,
    footerScenarioHints,
    showGazpromRegistryToggle,
    gazpromRegistryOnly,
    setGazpromRegistryOnly,
            isSelectingAccessories,
    flowmeterResume,
    handleResumeFlowmeterScenario,
    imagePreview,
    handleRemoveAttachment,
    selectedPdf,
    fileInputRef,
    handleFileSelect,
    fileInputAccept,
    attachButtonTitle,
    inputRef,
    handleInputChange,
    handleKeyDown,
    inputValue,
    isLiquidTzLikeStep,
    isLiquidTzCommentsStep,
    isGasSpuApplicationTzCommentsStep,
    isOrderPdfStep,
    handleSend,
    selectedImage,
    selectedPdfMode,
    handleCloseDeveloperContact,
    renderResizeHandles,
  } = useChatWidget();

  return (
    <div
      ref={chatWidgetRef}
      className={`chat-widget${isOpen ? '' : ' chat-widget--launcher-only'}`}
      style={{
        ['--chat-window-width']: `${chatWindowWidth}px`,
        ['--chat-widget-width']: `${chatWindowWidth + WIDGET_CONTAINER_EXTRA}px`,
      }}
    >
      <div className="chat-widget__launcher">
        {!isOpen && showGreetingTeaser && !isWidgetEmbedded() ? (
          <div className="chat-widget__greeting-teaser" role="status">
            <button
              type="button"
              className="chat-widget__greeting-teaser-close"
              aria-label="Скрыть приветствие"
              onClick={() => dismissGreetingTeaser(setShowGreetingTeaser)}
            >
              ×
            </button>
            <button
              type="button"
              className="chat-widget__greeting-teaser-text"
              onClick={toggleOpen}
            >
              {CHAT_GREETING_TEASER_TEXT}
            </button>
          </div>
        ) : null}
        <button
          type="button"
          className={`chat-widget__toggle ${isOpen ? 'chat-widget__toggle--open' : 'chat-widget__toggle--pulse'}`}
          onClick={toggleOpen}
          aria-label={isOpen ? 'Закрыть чат' : 'Открыть чат'}
          aria-expanded={isOpen}
          aria-controls="turbo-don-chat-window"
        />
      </div>

      <div
        ref={chatPanelRef}
        id="turbo-don-chat-window"
        className={`chat-widget__panel${isOpen ? ' chat-widget__panel--visible' : ''}`}
        aria-hidden={!isOpen}
        style={{
          ['--chat-window-height']: `${chatWindowHeight}px`,
          ['--chat-window-width']: `${chatWindowWidth}px`,
        }}
      >
        <div
          ref={chatWindowRef}
          className={`chat-widget__window ${isOpen ? 'chat-widget__window--visible' : ''}${
            isOrderFileDropEnabled ? ' chat-widget__window--file-drop-enabled' : ''
          }${isOrderFileDragActive ? ' chat-widget__window--file-drop-active' : ''}${
            isDeveloperContactOpen ? ' chat-widget__window--developer-flip' : ''
          }`}
          onDragEnter={handleOrderFileDragEnter}
          onDragOver={handleOrderFileDragOver}
          onDragLeave={handleOrderFileDragLeave}
          onDrop={handleOrderFileDrop}
        >
        <div className={`chat-widget__flip${isDeveloperContactOpen ? ' chat-widget__flip--open' : ''}`}>
          <div className="chat-widget__flip-inner">
            <div className="chat-widget__flip-face chat-widget__flip-face--front">
        <header
          ref={chatHeaderRef}
          className={`chat-widget__header${
            chatWindowWidth <= 420 ? ' chat-widget__header--compact' : ''
          }${chatWindowWidth <= 320 ? ' chat-widget__header--narrow' : ''}`}
        >
          <div className="chat-widget__header-info">
            <div className="chat-widget__avatar" />
            <div>
              <div className="chat-widget__title">Turbo-don чат</div>
              <div className="chat-widget__subtitle">Онлайн • обычно отвечает за пару секунд</div>
            </div>
          </div>
          <div className="chat-widget__header-actions">
            <button
              type="button"
              className="chat-widget__developer-contact"
              onClick={handleOpenDeveloperContact}
              aria-label="Связаться с разработчиком сервиса"
              title="Связаться с разработчиком"
            >
              <DeveloperContactIcon className="chat-widget__developer-contact-icon" width={18} height={18} />
              <span className="chat-widget__developer-contact-label">Связаться с разработчиком</span>
            </button>
            <button type="button" className="chat-widget__close" onClick={toggleOpen} aria-label="Закрыть чат">
              ×
            </button>
          </div>
        </header>

        <div ref={chatMessagesRef} className="chat-widget__messages">
          {messages.map((message) => (
            <div
              key={message.id}
              className={`chat-widget__message chat-widget__message--${message.from}${
                message.from === 'bot' && isTextOnlyBotMessage(message)
                  ? ' chat-widget__message--text-only'
                  : ''
              }${
                message.kind === 'order_specs_confirm' ? ' chat-widget__message--order-specs-confirm' : ''
              }${
                message.kind === 'equipment_no_match' ? ' chat-widget__message--equipment-no-match' : ''
              }${
                message.kind === 'order_specs_text_clarify'
                  ? ' chat-widget__message--order-specs-clarify'
                  : ''
              }${
                message.kind === 'competitor_mask_card' ? ' chat-widget__message--competitor-mask' : ''
              }${
                message.kind === 'competitor_comparison_card' ? ' chat-widget__message--competitor-compare' : ''
              }`}
              {...(message.kind === 'order_specs_confirm'
                ? { 'data-order-specs-confirm-id': String(message.id) }
                : {})}
            >
              <div
                className={`chat-widget__bubble${
                  isLiquidTzBotMessage(message) ? ' chat-widget__bubble--tz-shell' : ''
                }${
                  message.kind === 'liquid_verification_contact' ? ' chat-widget__bubble--consult-shell' : ''
                }${message.kind === 'gas_spu_card' ? ' chat-widget__bubble--gas-spu' : ''}${
                  message.kind === 'gas_spu_review' ? ' chat-widget__bubble--gas-spu-review' : ''
                }${message.kind === 'order_specs_confirm' ? ' chat-widget__bubble--order-specs-confirm' : ''}${
                  message.kind === 'equipment_no_match' ? ' chat-widget__bubble--equipment-no-match' : ''
                }${message.kind === 'order_specs_text_clarify' ? ' chat-widget__bubble--order-specs-clarify' : ''}${
                  message.kind === 'faq_card' ? ' chat-widget__bubble--faq-shell' : ''
                }${message.kind === 'service_center_picker' ? ' chat-widget__bubble--sc-picker' : ''}${
                  message.from === 'bot' && isTextOnlyBotMessage(message)
                    ? ' chat-widget__bubble--text-only'
                    : ''
                }${
                  Array.isArray(message.ragSources) && message.ragSources.length
                    ? ' chat-widget__bubble--rag-sources'
                    : ''
                }${
                  message.kind === 'competitor_mask_card'
                    ? ` chat-widget__bubble--competitor-mask${
                        message.text ? ' chat-widget__bubble--competitor-mask-with-text' : ''
                      }`
                    : ''
                }${
                  message.kind === 'competitor_comparison_card'
                    ? ' chat-widget__bubble--competitor-compare'
                    : ''
                }`}
              >
                {message.kind === 'equipment' && message.equipment?.length ? (
                  <EquipmentShowcase
                    items={message.equipment}
                    onPick={(item) => {
                      if (!awaitingEquipmentSelection || isEquipmentPriceActionBusy) return;
                      handleGetPriceHint(item);
                    }}
                    onCurrentItemChange={syncSliderEquipment}
                    pickDisabled={!awaitingEquipmentSelection || isEquipmentPriceActionBusy}
                  />
                ) : message.kind === 'equipment_no_match' && message.noMatchAnalysis ? (
                  <EquipmentNoMatchCard
                    analysis={message.noMatchAnalysis}
                    editBusy={isTyping}
                    onRetry={() => handleReturnToOrderSpecsConfirm()}
                  />
                ) : message.kind === 'order_specs_confirm' && message.orderSpecsRows?.length ? (
                  <OrderSpecsConfirmTable
                    title={message.orderSpecsTitle}
                    rows={message.orderSpecsRows}
                    footer={message.text}
                    editBusy={isTyping}
                    onEditRow={
                      hintState.currentState === 'order_specs_confirm' &&
                      message.id === latestOrderSpecsConfirmId
                        ? handleOrderSpecsEdit
                        : undefined
                    }
                    flowMaxAt25Enabled={orderSpecsFlowMaxAt25Enabled}
                    onFlowMaxAt25Toggle={
                      hintState.currentState === 'order_specs_confirm' &&
                      message.id === latestOrderSpecsConfirmId
                        ? handleOrderSpecsFlowMaxAt25Toggle
                        : undefined
                    }
                    qmaxHint={
                      hintState.currentState === 'order_specs_confirm' &&
                      message.id === latestOrderSpecsConfirmId
                        ? qmaxHintView
                        : null
                    }
                    onDeveloperContact={
                      hintState.currentState === 'order_specs_confirm' &&
                      message.id === latestOrderSpecsConfirmId
                        ? handleOpenDeveloperContact
                        : undefined
                    }
                  />
                ) : message.kind === 'order_specs_text_clarify' && message.orderSpecsClarifyPreview ? (
                  <OrderSpecsTextClarify preview={message.orderSpecsClarifyPreview} />
                ) : message.kind === 'gas_spu_review' && message.gasSpuReviewRows?.length ? (
                  <>
                    <GasSpuReviewBlock
                      title={message.gasSpuReviewTitle}
                      rows={message.gasSpuReviewRows}
                      headingId={`gas-spu-review-h-${message.id}`}
                    />
                    {message.text ? (
                      <div className="chat-widget__gas-spu-review-footer">{message.text}</div>
                    ) : null}
                  </>
                ) : message.kind === 'gas_spu_card' && message.gasSpuCard ? (
                  <GasSpuResultCard
                    card={message.gasSpuCard}
                    specRows={message.gasSpuSpecRows}
                    leaveBusy={isTyping}
                    onLeaveRequest={
                      hintState.currentState === 'verification_installations_gas' &&
                      gasSpuRef.current?.step === 'gas_done'
                        ? () => handleHintSelect({ text: GAS_SPU_LEAVE_REQUEST })
                        : undefined
                    }
                  />
                ) : message.kind === 'accessories' && message.accessories?.length ? (
                  <AccessoriesSelector
                    items={message.accessories}
                    selectedIds={selectedAccessoryIds}
                    onToggle={handleAccessoryToggle}
                  />
                ) : message.kind === 'tkpPdf' ? (
                  <>
                    {message.text && <span className="chat-widget__message-text">{message.text}</span>}
                    <TkpPdfCard pdf={message.pdf} />
                  </>
                ) : message.kind === 'faq_card' ? (
                  <FaqCard card={message.faqCard} />
                ) : message.kind === 'service_center_picker' ? (
                  <ServiceCenterPicker intro={message.serviceCenterIntro} />
                ) : message.kind === 'competitor_comparison_card' && message.competitorComparisonCard ? (
                  <CompetitorComparisonCard card={message.competitorComparisonCard} />
                ) : message.kind === 'competitor_mask_card' && message.competitorMaskCard ? (
                  <>
                    {message.text ? (
                      <span className="chat-widget__message-text chat-widget__message-text--competitor">
                        {message.text}
                      </span>
                    ) : null}
                    <CompetitorMaskCard card={message.competitorMaskCard} />
                  </>
                ) : message.kind === 'liquid_verification_contact' ? (
                  <>
                    {message.text && (
                      <span className="chat-widget__liquid-consult-intro">{message.text}</span>
                    )}
                    <LiquidVerificationConsultCard />
                  </>
                ) : isLiquidTzBotMessage(message) ? (
                  <LiquidTzPromptCard templateUrl={LIQUID_TZ_QUESTIONNAIRE_URL} />
                ) : (
                  <>
                {message.text && <span className="chat-widget__message-text">{message.text}</span>}
                {Array.isArray(message.ragSources) && message.ragSources.length > 0 ? (
                  <RagSourcesCard sources={message.ragSources} />
                ) : null}
                {(message.imageUrl || message.imagePreview) && (
                  <div className="chat-widget__image">
                    <img
                      src={message.imageUrl || message.imagePreview}
                      alt="Прикреплённое фото"
                      onClick={() => window.open(message.imageUrl || message.imagePreview, '_blank')}
                    />
                  </div>
                )}
                {message.attachmentUrl ? (
                  <AttachmentPdfCard
                    url={message.attachmentUrl}
                    filename={message.pdfName}
                    title={message.pdfName?.includes('Памятка') ? 'Скачать памятку' : 'Скачать вложение'}
                  />
                ) : message.pdfName ? (
                  <div className="chat-widget__attachment">
                    <a
                      href="#"
                      onClick={(ev) => {
                        ev.preventDefault();
                      }}
                    >
                      📎 {message.pdfName || 'Вложение'}
                    </a>
                  </div>
                ) : null}
                  </>
                )}
              </div>
              <div className="chat-widget__meta">
                <span className="chat-widget__time">{formatTime(message.time)}</span>
              </div>
            </div>
          ))}

          {hintState.currentState === 'equipment_household_gas_dev' && (
            <div className="chat-widget__message chat-widget__message--bot chat-widget__message--grand-price">
              <div className="chat-widget__bubble chat-widget__bubble--grand-price">
                <GrandGasMetersPriceBlock onLeaveRequest={handleGrandGasLeaveRequest} />
              </div>
            </div>
          )}

          {isTyping && (
            <div className="chat-widget__message chat-widget__message--bot">
              <div
                className={`chat-widget__bubble chat-widget__bubble--typing${
                  typingDetailsOpen ? ' chat-widget__bubble--typing-expanded' : ''
                }`}
              >
                <button
                  type="button"
                  className="chat-widget__typing-toggle"
                  onClick={toggleTypingDetails}
                  aria-expanded={typingDetailsOpen}
                  aria-label={
                    typingDetailsOpen ? 'Скрыть статус, показать индикатор' : 'Показать краткий статус бота'
                  }
                  title={
                    typingDetailsOpen
                      ? 'Нажмите, чтобы снова показать три точки'
                      : 'Нажмите, чтобы увидеть, что сейчас делает бот'
                  }
                >
                  {typingDetailsOpen ? (
                    <span className="chat-widget__typing-status-text">
                      {typingStage || 'Обработка…'}
                    </span>
                  ) : (
                    <span className="typing-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                  )}
                </button>
              </div>
              <div className="chat-widget__meta">
                <span className="chat-widget__time">{typingDetailsOpen ? 'статус' : 'печатает…'}</span>
              </div>
            </div>
          )}

        </div>

        <div
          ref={chatFooterRef}
          className={`chat-widget__footer${
            isOrderFileDropEnabled ? ' chat-widget__footer--file-drop-enabled' : ''
          }${isOrderFileDragActive ? ' chat-widget__footer--file-drop-active' : ''}`}
        >
          {hintState.currentState === 'equipment_price_phone' && SHOW_EQUIPMENT_PRICE_DEBUG && (
            <div className="chat-widget__hints chat-widget__hints--debug">
              <button
                type="button"
                className="chat-widget__hint chat-widget__hint--debug"
                onClick={handleDebugSkipEquipmentPriceVerify}
                disabled={isEquipmentPriceActionBusy}
                title="Временно: имитирует подтверждённую почту и переход к расчёту цены. Работает только если Django settings.DEBUG = True."
              >
                debug
              </button>
            </div>
          )}
          {awaitingEquipmentSelection && (
            <div className="chat-widget__hints">
              <button
                type="button"
                className="chat-widget__hint"
                onClick={handleGetPriceHint}
                disabled={isEquipmentPriceActionBusy}
              >
                Получить цену
              </button>
            </div>
          )}
          {showExactCostHint && !awaitingEquipmentSelection && !isPriceVerificationStep && (
            <div className="chat-widget__hints">
              <button type="button" className="chat-widget__hint" onClick={handleExactCostHint}>
                Рассчитать точную стоимость
              </button>
            </div>
          )}
          {showTkpPdfHint && !awaitingEquipmentSelection && !showExactCostHint && (
            <div className="chat-widget__hints">
              <button type="button" className="chat-widget__hint" onClick={handleTkpPdfHint}>
                Получить ТКП
              </button>
            </div>
          )}
          {isFlowmeterScenario && (
            <div className="chat-widget__hints">
              <button type="button" className="chat-widget__hint chat-widget__hint--back" onClick={handleBack}>
                ← Вернуться
              </button>
            </div>
          )}
          {footerScenarioHints.length > 0 && !awaitingEquipmentSelection && !showExactCostHint && !showTkpPdfHint && !isSelectingAccessories && (
            <div className="chat-widget__hints">
              {hintState.showBack && !isFlowmeterScenario && (
                <button type="button" className="chat-widget__hint chat-widget__hint--back" onClick={handleBack}>
                  ← Вернуться
                </button>
              )}
              {footerScenarioHints.map((hint, index) => (
                <button
                  type="button"
                  key={index}
                  className="chat-widget__hint"
                  onClick={() => handleHintSelect(hint)}
                >
                  {hint.text}
                </button>
              ))}
              {showGazpromRegistryToggle && (
                <button
                  type="button"
                  className={`chat-widget__hint chat-widget__hint--registry${gazpromRegistryOnly ? ' chat-widget__hint--registry-selected' : ''}`}
                  onClick={() => setGazpromRegistryOnly((selected) => !selected)}
                  aria-pressed={gazpromRegistryOnly}
                >
                  {GAZPROM_REGISTRY_HINT_TEXT}
                </button>
              )}
            </div>
          )}

          {hintState.showBack && !isFlowmeterScenario && (!hintState.hints || hintState.hints.length === 0) && !hintState.isFinal && !awaitingEquipmentSelection && !showExactCostHint && !showTkpPdfHint && !isSelectingAccessories && (
            <div className="chat-widget__hints">
              <button type="button" className="chat-widget__hint chat-widget__hint--back" onClick={handleBack}>
                ← Вернуться
              </button>
            </div>
          )}

          {flowmeterResume && hintState.currentState === 'start' && !awaitingEquipmentSelection && !showExactCostHint && !showTkpPdfHint && !isSelectingAccessories && (
            <div className="chat-widget__hints chat-widget__hints--resume">
              <button
                type="button"
                className="chat-widget__hint chat-widget__hint--resume"
                onClick={handleResumeFlowmeterScenario}
              >
                <span>Вернуться</span>
                <span aria-hidden="true">→</span>
              </button>
            </div>
          )}

          {isOrderFileDropEnabled && isOrderFileDragActive && (
            <div className="chat-widget__file-dropzone" aria-live="polite">
              <span className="chat-widget__file-dropzone-icon" aria-hidden="true">📎</span>
              <span>Отпустите PDF или DOCX, чтобы запустить подбор расходомеров</span>
            </div>
          )}

          {imagePreview && (
            <div className="chat-widget__image-preview">
              <img src={imagePreview} alt="Превью" />
              <button
                type="button"
                className="chat-widget__image-remove"
                onClick={handleRemoveAttachment}
                title="Удалить вложение"
              >
                ×
              </button>
            </div>
          )}
          {selectedPdf && !imagePreview && (
            <div className="chat-widget__pdf-preview">
              <span>📎 {selectedPdf.name}</span>
              <button type="button" className="chat-widget__image-remove" onClick={handleRemoveAttachment} title="Удалить PDF">
                ×
              </button>
            </div>
          )}

          <div className="chat-widget__input-row">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileSelect}
              accept={fileInputAccept}
              style={{ display: 'none' }}
            />

            <button
              type="button"
              className="chat-widget__attach-btn"
              onClick={() => fileInputRef.current?.click()}
              title={attachButtonTitle}
              disabled={hintState.hintsOnly}
            >
              📎
            </button>

            <textarea
              ref={inputRef}
              className="chat-widget__input"
              rows={1}
              placeholder={
                awaitingEquipmentSelection
                  ? 'Нажмите на карточку прибора или введите сообщение...'
                  : hintState.hintsOnly
                    ? 'Выберите среду'
                    : isOrderPdfStep
                      ? 'Опишите характеристики текстом или прикрепите PDF/DOCX…'
                    : isLiquidTzLikeStep
                      ? 'Прикрепите файл ТЗ'
                      : isLiquidTzCommentsStep || isGasSpuApplicationTzCommentsStep
                        ? 'Комментарии к ТЗ (или «-» / «нет»)'
                        : hintState.expectsInput
                        ? 'Введите информацию...'
                        : 'Напишите сообщение...'
              }
              value={inputValue}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              disabled={hintState.hintsOnly}
              readOnly={hintState.hintsOnly}
            />
            <button
              type="button"
              className="chat-widget__send-btn"
              onClick={handleSend}
              disabled={(!inputValue.trim() && !selectedImage && !selectedPdf) || (hintState.hintsOnly && selectedPdfMode !== PDF_MODE_ORDER_SPECS)}
            >
              ➤
            </button>
          </div>
        </div>
            </div>
            <div className="chat-widget__flip-face chat-widget__flip-face--back">
              <DeveloperContactPanel
                onClose={handleCloseDeveloperContact}
                isOpen={isDeveloperContactOpen}
              />
            </div>
          </div>
        </div>
        </div>
        {isOpen && !isDeveloperContactOpen ? renderResizeHandles() : null}
      </div>
    </div>
  );
}
