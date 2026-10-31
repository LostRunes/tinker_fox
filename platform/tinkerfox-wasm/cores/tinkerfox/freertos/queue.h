// FreeRTOS queues: real ring buffers (useful between interrupt handlers and loop()). With one
// thread, a blocking receive on an empty queue waits out its timeout, letting time (and ISRs) run.
#pragma once
#include "FreeRTOS.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct tf_queue *QueueHandle_t;

QueueHandle_t xQueueCreate(UBaseType_t length, UBaseType_t itemSize);
void vQueueDelete(QueueHandle_t queue);
BaseType_t xQueueSend(QueueHandle_t queue, const void *item, TickType_t ticksToWait);
BaseType_t xQueueSendToFront(QueueHandle_t queue, const void *item, TickType_t ticksToWait);
BaseType_t xQueueOverwrite(QueueHandle_t queue, const void *item);
BaseType_t xQueueReceive(QueueHandle_t queue, void *buffer, TickType_t ticksToWait);
BaseType_t xQueuePeek(QueueHandle_t queue, void *buffer, TickType_t ticksToWait);
UBaseType_t uxQueueMessagesWaiting(QueueHandle_t queue);
UBaseType_t uxQueueSpacesAvailable(QueueHandle_t queue);
BaseType_t xQueueReset(QueueHandle_t queue);
#define xQueueSendToBack xQueueSend
#define xQueueSendFromISR(q, item, woken) xQueueSend((q), (item), 0)
#define xQueueSendToBackFromISR(q, item, woken) xQueueSend((q), (item), 0)
#define xQueueSendToFrontFromISR(q, item, woken) xQueueSendToFront((q), (item), 0)
#define xQueueOverwriteFromISR(q, item, woken) xQueueOverwrite((q), (item))
#define xQueueReceiveFromISR(q, buf, woken) xQueueReceive((q), (buf), 0)
#define uxQueueMessagesWaitingFromISR uxQueueMessagesWaiting

#ifdef __cplusplus
}
#endif
