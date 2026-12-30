use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    features::{
        audit::{record_audit_with_pool, ActorType, NewAuditLog},
        copilot_chat::{
            dto::{ChatHistoryQuery, CopilotMessageDto, SendChatResponse},
            error, repository,
            tools::{execute_read_only_tool, parse_and_validate_tool_call, tool_catalog_description},
        },
    },
    shared::{
        error::AppError,
        llm_client::{parse_json_payload, LlmClient, LlmRequest},
    },
};

const MAX_TOOL_ROUNDS: usize = 3;

#[derive(Debug, PartialEq, Eq)]
pub enum AgentStepDecision {
    CallTool {
        tool_name: String,
        tool_args: Value,
    },
    FinalAnswer(String),
}

pub fn parse_agent_step_decision(raw_text: &str) -> Result<AgentStepDecision, AppError> {
    let val = parse_json_payload(raw_text)?;
    let action = val
        .get("action")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase())
        .ok_or_else(|| {
            AppError::upstream(
                "COPILOT_INVALID_RESPONSE",
                "Respons LLM tidak menyertakan field 'action'.",
            )
        })?;

    match action.as_str() {
        "call_tool" => {
            let tool_name = val
                .get("tool_name")
                .and_then(Value::as_str)
                .ok_or_else(|| {
                    AppError::upstream(
                        "COPILOT_INVALID_RESPONSE",
                        "Respons 'call_tool' tidak menyertakan 'tool_name'.",
                    )
                })?
                .to_string();
            let tool_args = val.get("tool_args").cloned().unwrap_or(Value::Null);
            Ok(AgentStepDecision::CallTool {
                tool_name,
                tool_args,
            })
        }
        "final_answer" => {
            let answer = val
                .get("answer")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    AppError::upstream(
                        "COPILOT_INVALID_RESPONSE",
                        "Respons 'final_answer' tidak memuat teks 'answer'.",
                    )
                })?
                .to_string();
            Ok(AgentStepDecision::FinalAnswer(answer))
        }
        other => Err(AppError::upstream(
            "COPILOT_INVALID_RESPONSE",
            format!("Action LLM '{other}' tidak dikenal."),
        )),
    }
}

pub async fn list_messages(
    pool: &PgPool,
    business_id: Uuid,
    query: ChatHistoryQuery,
) -> Result<Vec<CopilotMessageDto>, AppError> {
    let limit = query.limit.unwrap_or(50).clamp(1, 200);
    Ok(repository::list_recent_messages(pool, business_id, limit).await?)
}

pub async fn send_message(
    pool: &PgPool,
    llm: &LlmClient,
    business_id: Uuid,
    raw_message: &str,
) -> Result<SendChatResponse, AppError> {
    let trimmed = raw_message.trim();
    if trimmed.is_empty() {
        return Err(error::invalid_chat_input("Pesan chat tidak boleh kosong."));
    }
    if trimmed.len() > 2000 {
        return Err(error::invalid_chat_input(
            "Panjang pesan maksimal 2000 karakter.",
        ));
    }

    // Acquire quota for the first LLM round before writing the user message to DB.
    let mut initial_ticket = Some(llm.acquire_quota(business_id)?);

    let user_message = match repository::insert_message(pool, business_id, "user", trimmed).await {
        Ok(msg) => msg,
        Err(err) => {
            if let Some(ticket) = initial_ticket.take() {
                llm.release_quota(ticket);
            }
            return Err(err.into());
        }
    };
    let recent_history = match repository::list_recent_messages(pool, business_id, 10).await {
        Ok(msgs) => msgs,
        Err(err) => {
            if let Some(ticket) = initial_ticket.take() {
                llm.release_quota(ticket);
            }
            return Err(err.into());
        }
    };

    let history_text = recent_history
        .iter()
        .map(|m| format!("{}: {}", m.role, m.content))
        .collect::<Vec<_>>()
        .join("\n");

    let system_prompt = format!(
        "Anda adalah AI Financial Co-Pilot untuk UMKM kuliner (akses baca-saja). \
         Anda TIDAK BOLEH menghitung ulang angka keuangan secara manual atau mengarang data, \
         dan TIDAK BOLEH mengubah/menghapus data. \
         {tool_catalog}\n\
         Keluarkan HANYA objek JSON valid dengan salah satu format:\n\
         1) {{\"action\":\"call_tool\",\"tool_name\":\"...\",\"tool_args\":{{...}}}}\n\
         2) {{\"action\":\"final_answer\",\"answer\":\"jawaban dalam Bahasa Indonesia\"}}",
        tool_catalog = tool_catalog_description()
    );

    let mut tool_transcript = Vec::<Value>::new();
    let mut tools_used = Vec::<String>::new();
    let mut final_answer = None;

    for _round in 0..MAX_TOOL_ROUNDS {
        let user_prompt = format!(
            "Riwayat percakapan singkat:\n{history_text}\n\n\
             Hasil tool baca-saja sejauh ini (JSON):\n{}\n\n\
             Pertanyaan terbaru pengguna: {trimmed}\n\
             Jika data belum lengkap, panggil 1 tool yang relevan. Jika sudah cukup, kembalikan final_answer.",
            serde_json::to_string(&tool_transcript).unwrap_or_else(|_| "[]".into())
        );

        // Round 0 uses the pre-acquired ticket; subsequent tool rounds consume 1 quota unit each.
        if initial_ticket.take().is_none() {
            let _ = llm.acquire_quota(business_id)?;
        }

        let llm_resp = llm
            .generate(&LlmRequest {
                system_prompt: Some(system_prompt.clone()),
                user_prompt,
                media: Vec::new(),
                expect_json: true,
            })
            .await?;

        match parse_agent_step_decision(&llm_resp.raw_text)? {
            AgentStepDecision::FinalAnswer(answer) => {
                final_answer = Some(answer);
                break;
            }
            AgentStepDecision::CallTool {
                tool_name,
                tool_args,
            } => {
                let tool = parse_and_validate_tool_call(&tool_name, &tool_args).map_err(|reason| {
                    AppError::upstream("COPILOT_TOOL_REJECTED", reason)
                })?;
                let result = execute_read_only_tool(pool, business_id, tool, &tool_args).await?;
                tools_used.push(tool.as_str().to_string());
                tool_transcript.push(serde_json::json!({
                    "tool_name": tool.as_str(),
                    "result": result,
                }));
            }
        }
    }

    let answer_text = final_answer.unwrap_or_else(|| {
        "Data baca-saja sudah diambil, namun saya belum dapat merangkum jawaban akhir. Silakan persempit pertanyaan Anda (mis. tanyakan ringkasan kas atau laba rugi rentang tanggal tertentu).".to_string()
    });

    let assistant_message =
        repository::insert_message(pool, business_id, "assistant", &answer_text).await?;

    let _ = record_audit_with_pool(
        pool,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Agent,
            entity_type: "copilot_message".to_string(),
            entity_id: assistant_message.id,
            action: "COPILOT_CHAT_REPLIED".to_string(),
            before_state: None,
            after_state: Some(serde_json::json!({
                "user_message_id": user_message.id,
                "tools_used": &tools_used
            })),
        },
    )
    .await;

    Ok(SendChatResponse {
        user_message,
        assistant_message,
        tools_used,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_agent_step_decisions_and_rejects_invalid_action() {
        let call = parse_agent_step_decision(
            r#"{"action":"call_tool","tool_name":"get_cash_summary","tool_args":{}}"#,
        )
        .unwrap();
        assert!(matches!(call, AgentStepDecision::CallTool { tool_name, .. } if tool_name == "get_cash_summary"));

        let final_ans = parse_agent_step_decision(
            r#"```json
{"action":"final_answer","answer":"Saldo kas Anda Rp1.250.000."}
```"#,
        )
        .unwrap();
        assert_eq!(
            final_ans,
            AgentStepDecision::FinalAnswer("Saldo kas Anda Rp1.250.000.".to_string())
        );

        assert!(parse_agent_step_decision(r#"{"action":"run_sql","sql":"DELETE FROM ledger_entries"}"#).is_err());
    }
}
