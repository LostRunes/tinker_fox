// Minimal FreeRTOS for Tinker Fox's ESP32 core: types, ticks, critical sections. Tasks run cooperatively on
// their own stacks (see task.h); critical sections keep the scheduler from switching tasks.
#pragma once
#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>

typedef int BaseType_t;
typedef unsigned int UBaseType_t;
typedef uint32_t TickType_t;
typedef uint32_t StackType_t;

#define pdFALSE ((BaseType_t)0)
#define pdTRUE ((BaseType_t)1)
#define pdFAIL pdFALSE
#define pdPASS pdTRUE
#define errQUEUE_EMPTY ((BaseType_t)0)
#define errQUEUE_FULL ((BaseType_t)0)
#define portMAX_DELAY ((TickType_t)0xffffffffUL)
#define configTICK_RATE_HZ 1000
#define portTICK_PERIOD_MS ((TickType_t)1000 / configTICK_RATE_HZ)
#define portTICK_RATE_MS portTICK_PERIOD_MS
#define pdMS_TO_TICKS(ms) ((TickType_t)(ms))
#define pdTICKS_TO_MS(t) ((uint32_t)(t))
#define configMAX_PRIORITIES 25
#define configMINIMAL_STACK_SIZE 768
#define tskNO_AFFINITY ((BaseType_t)0x7FFFFFFF)
#define portNUM_PROCESSORS 2
#define CONFIG_FREERTOS_NUMBER_OF_CORES 2

typedef struct {
  uint32_t owner;
  uint32_t count;
} portMUX_TYPE;
#define portMUX_INITIALIZER_UNLOCKED {0, 0}
#ifdef __cplusplus
extern "C" {
#endif
void vPortEnterCritical(void);
void vPortExitCritical(void);
#ifdef __cplusplus
}
#endif
#define portENTER_CRITICAL(mux) ((void)(mux), vPortEnterCritical())
#define portEXIT_CRITICAL(mux) ((void)(mux), vPortExitCritical())
#define portENTER_CRITICAL_ISR(mux) ((void)(mux), vPortEnterCritical())
#define portEXIT_CRITICAL_ISR(mux) ((void)(mux), vPortExitCritical())
#define portENTER_CRITICAL_SAFE(mux) ((void)(mux), vPortEnterCritical())
#define portEXIT_CRITICAL_SAFE(mux) ((void)(mux), vPortExitCritical())
#define taskENTER_CRITICAL(mux) ((void)(mux), vPortEnterCritical())
#define taskEXIT_CRITICAL(mux) ((void)(mux), vPortExitCritical())
#define taskENTER_CRITICAL_ISR(mux) ((void)(mux), vPortEnterCritical())
#define taskEXIT_CRITICAL_ISR(mux) ((void)(mux), vPortExitCritical())
#define portDISABLE_INTERRUPTS() ((void)0)
#define portENABLE_INTERRUPTS() ((void)0)
#define portYIELD_FROM_ISR(...) ((void)0)
#define portYIELD() ((void)0)
#define xPortGetCoreID() ((BaseType_t)1)
#define portGET_CORE_ID() ((BaseType_t)1)
#define configASSERT(x) ((void)(x))
