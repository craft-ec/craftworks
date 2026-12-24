//! PUTS WHAT IT IS HANDED, and says what the node answered; asked to FOLLOW, it then subscribes to what it put (a node
//! serves others a copy it uses). Message: `follow (0 | 1) ‖ code len (u32) ‖ code ‖ params len (u32) ‖ params
//! ‖ state`. Answer: the contract's id (32) ‖ `ok`, or ‖ the node's words.
use freenet_stdlib::prelude::*;

pub struct Puts;

fn part(b: &[u8]) -> Option<(&[u8], &[u8])> {
    let (n, rest) = b.split_first_chunk::<4>()?;
    rest.split_at_checked(u32::from_le_bytes(*n) as usize)
}

#[delegate]
impl DelegateInterface for Puts {
    fn process(
        _ctx: &mut DelegateCtx,
        _params: Parameters<'static>,
        _origin: Option<MessageOrigin>,
        message: InboundDelegateMsg,
    ) -> Result<Vec<OutboundDelegateMsg>, DelegateError> {
        Ok(match message {
            InboundDelegateMsg::ApplicationMessage(m) => {
                let bad = || DelegateError::Other("not a PUT".into());
                let (follow, rest) = m.payload.split_first().ok_or_else(bad)?;
                let (code, rest) = part(rest).ok_or_else(bad)?;
                let (params, state) = part(rest).ok_or_else(bad)?;
                let contract = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
                    std::sync::Arc::new(ContractCode::from(code.to_vec())),
                    Parameters::from(params.to_vec()),
                )));
                let mut put = PutContractRequest::new(contract, WrappedState::new(state.to_vec()), RelatedContracts::default());
                put.context = DelegateContext::new(vec![*follow]);
                vec![OutboundDelegateMsg::PutContractRequest(put)]
            }
            InboundDelegateMsg::PutContractResponse(r) if r.result.is_ok() && r.context.as_ref() == [1] => {
                vec![OutboundDelegateMsg::SubscribeContractRequest(SubscribeContractRequest::new(r.contract_id))]
            }
            InboundDelegateMsg::SubscribeContractResponse(r) => {
                let said = match r.result {
                    Ok(()) => "ok".into(),
                    Err(e) => format!("put, not followed: {e}"),
                };
                let out = [r.contract_id.as_bytes(), said.as_bytes()].concat();
                vec![OutboundDelegateMsg::ApplicationMessage(ApplicationMessage::new(out))]
            }
            InboundDelegateMsg::PutContractResponse(r) => {
                let said = match r.result {
                    Ok(()) => "ok".into(),
                    Err(e) => e,
                };
                let out = [r.contract_id.as_bytes(), said.as_bytes()].concat();
                vec![OutboundDelegateMsg::ApplicationMessage(ApplicationMessage::new(out))]
            }
            _ => vec![],
        })
    }
}
